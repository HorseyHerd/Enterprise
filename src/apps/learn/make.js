// Enterprise Learn: making questions. Offline makers that need no AI (a word list or a table of pairs, notes, math
// practice), and the prompts and readers used when an AI model writes questions or a whole course outline.
// Everything a maker writes is marked (made or ai) so the author is asked to check it before it counts as reviewed.
// No DOM: runs in tests and anywhere.
import { rid, shuffle, norm, tilesOf, TYPES, questionText, fmtNumber, blanksOf, problems } from './quiz.js';
import { newQuestion, cleanQuestion, SUBJECTS, LEVELS, subjectOf } from './model.js';

const str = (v) => (v == null ? '' : String(v));
const arr = (v) => (Array.isArray(v) ? v : []);
const pickN = (list, n, rand) => shuffle(list, rand).slice(0, n);
const ri = (a, b, rand) => a + Math.floor(rand() * (b - a + 1));
const uniq = (list, key = (x) => x) => { const seen = new Set(); return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

/* ============================== Tables and pairs ============================== */
/** Read CSV or tab-separated text into rows of cells. Handles quotes, and guesses the separator (comma, semicolon or tab). */
export function parseCSV(text) {
  const t = str(text).replace(/^\uFEFF/, ''); const first = t.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/\t/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x));
}

const SEPS = ['\t', ' — ', ' – ', ' - ', ' = ', ' -> ', ' → ', ' : ', ': ', ';', ','];
const HEAD_A = /^(term|terms|word|words|question|questions|front|english|country|countries|name|names|prompt|left)$/i;
const HEAD_B = /^(definition|definitions|meaning|meanings|answer|answers|back|translation|capital|capitals|right)$/i;
/**
 * Pairs from a word list or a two-column table: "dog - perro", "France: Paris", "term<TAB>definition", CSV…
 * The separator used by most lines wins. Returns [{a, b}].
 */
export function readPairs(text) {
  const t = str(text);
  if (/^[^\n]*"[^\n]*"/.test(t) && /[,;\t]/.test(t)) { // quoted CSV: use a real reader
    const rows = parseCSV(t).filter((r) => r.length >= 2 && r[0] && r[1]);
    if (rows.length >= 2) return tidyPairs(rows.map((r) => ({ a: r[0], b: r[1] })));
  }
  const lines = t.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  let best = null, bestN = 0;
  for (const sep of SEPS) { let n = 0; for (const l of lines) { const i = l.indexOf(sep); if (i > 0 && i < l.length - sep.length) n++; } if (n > bestN) { best = sep; bestN = n; } }
  if (!best || bestN < Math.min(2, lines.length) || bestN < lines.length * 0.5) return [];
  const out = [];
  for (const l of lines) { const i = l.indexOf(best); if (i <= 0) continue; out.push({ a: l.slice(0, i).trim(), b: l.slice(i + best.length).trim() }); }
  return tidyPairs(out);
}
function tidyPairs(list) {
  let out = list.map((p) => ({ a: str(p.a).trim().slice(0, 300), b: str(p.b).trim().slice(0, 600) })).filter((p) => p.a && p.b);
  if (out.length > 2 && HEAD_A.test(out[0].a) && HEAD_B.test(out[0].b)) out.shift();
  return uniq(out, (p) => norm(p.a) + '|' + norm(p.b)).slice(0, 400);
}

export const PAIR_KINDS = [
  { id: 'choice', label: 'Choose the answer', desc: 'Shows the left side; pick the right side from four.' },
  { id: 'reverse', label: 'Choose the other way round', desc: 'Shows the right side; pick the left side.' },
  { id: 'match', label: 'Match the pairs', desc: 'Four or five pairs at a time.' },
  { id: 'type', label: 'Type the answer', desc: 'Shows the left side; type the right side.' },
  { id: 'truefalse', label: 'True or false', desc: 'Is this the right pair?' },
  { id: 'cards', label: 'Flashcards', desc: 'Left on the front, right on the back.' },
  { id: 'listen', label: 'Type what you hear', desc: 'Reads the left side aloud (for languages).' },
  { id: 'words', label: 'Build the sentence', desc: 'For sentences: build the right side from word tiles.' },
];
const fill = (pattern, v) => (pattern && pattern.includes('{}') ? pattern.replace(/\{\}/g, v) : pattern ? `${pattern} ${v}` : v);
/** Wrong answers for a pair: other answers from the list, preferring ones of a similar length. */
function wrongFrom(pool, right, n, rand) {
  const others = uniq(pool.filter((x) => norm(x) !== norm(right)), norm);
  const L = right.length; const scored = shuffle(others, rand).map((x) => ({ x, d: Math.abs(x.length - L) / Math.max(4, L) + rand() * 0.6 }));
  return scored.sort((a, b) => a.d - b.d).slice(0, n).map((s) => s.x);
}
function choiceQ(prompt, right, wrong, extra = {}) {
  const q = newQuestion('choice', { prompt, made: true, ...extra });
  q.choices = [{ id: rid('a'), text: right }, ...wrong.map((w) => ({ id: rid('a'), text: w }))]; q.answer = [q.choices[0].id];
  return q;
}
/**
 * Questions from pairs. kinds: ids from PAIR_KINDS. ask / askBack: how to word the question ("What is the capital of {}?").
 * pool: all pairs of the list (wrong answers come from it), when pairs is one lesson's share of a longer list.
 */
export function fromPairs(pairs, { kinds = ['choice', 'match', 'type'], ask = '', askBack = '', rand = Math.random, pool = pairs } = {}) {
  const out = { cards: [], choice: [], reverse: [], truefalse: [], match: [], listen: [], words: [], type: [] };
  const As = pool.map((p) => p.a), Bs = pool.map((p) => p.b);
  for (const p of pairs) {
    if (kinds.includes('cards')) out.cards.push(newQuestion('flashcard', { prompt: fill(ask, p.a), back: p.b, made: true }));
    if (kinds.includes('choice') && Bs.length >= 2) out.choice.push(choiceQ(fill(ask, p.a), p.b, wrongFrom(Bs, p.b, 3, rand)));
    if (kinds.includes('reverse') && As.length >= 2) out.reverse.push(choiceQ(fill(askBack, p.b), p.a, wrongFrom(As, p.a, 3, rand)));
    if (kinds.includes('type') && p.b.length <= 60) out.type.push(newQuestion('type', { prompt: fill(ask, p.a), answers: [p.b], made: true }));
    if (kinds.includes('truefalse') && Bs.length >= 2) {
      const truth = rand() < 0.5; const shown = truth ? p.b : wrongFrom(Bs, p.b, 1, rand)[0] || p.b;
      out.truefalse.push(newQuestion('truefalse', { prompt: `“${p.a}” goes with “${shown}”.`, answer: truth || norm(shown) === norm(p.b), made: true, explain: truth ? '' : `“${p.a}” goes with “${p.b}”.` }));
    }
    if (kinds.includes('listen') && p.a.length <= 80) out.listen.push(newQuestion('type', { prompt: 'Type what you hear', say: p.a, listen: true, answers: [p.a], made: true }));
    if (kinds.includes('words')) { const t = tilesOf(p.b); if (t.length >= 3 && t.length <= 12) out.words.push(newQuestion('words', { prompt: fill(ask, p.a), answer: p.b, extra: pickN(uniq(Bs.flatMap(tilesOf).filter((w) => !t.some((x) => norm(x) === norm(w))), norm), 2, rand), made: true })); }
  }
  if (kinds.includes('match')) {
    const ok = pairs.filter((p) => p.b.length <= 80 && p.a.length <= 80);
    for (let i = 0; i + 1 < ok.length; i += 5) {
      let chunk = ok.slice(i, i + 5); if (chunk.length < 3 && out.match.length) { const last = out.match[out.match.length - 1]; if (last.pairs.length + chunk.length <= 7) { last.pairs.push(...chunk.map((p) => ({ id: rid('p'), left: p.a, right: p.b }))); continue; } }
      if (chunk.length < 2) break;
      out.match.push(newQuestion('match', { prompt: 'Match the pairs', pairs: chunk.map((p) => ({ id: rid('p'), left: p.a, right: p.b })), made: true }));
    }
  }
  return [...out.cards, ...out.choice, ...out.reverse, ...out.truefalse, ...out.match, ...out.listen, ...out.words, ...out.type];
}
/** Split a long list into lessons of n pairs; wrong answers still come from the whole list. */
export function lessonsFromPairs(pairs, { per = 8, title = 'Lesson', ...opts } = {}) {
  const out = [];
  for (let i = 0; i < pairs.length; i += per) {
    const part = pairs.slice(i, i + per); if (part.length < 2 && out.length) { out[out.length - 1].pairs.push(...part); continue; }
    out.push({ title: `${title} ${out.length + 1}`, pairs: part });
  }
  return out.map((l) => ({ title: l.title, questions: fromPairs(l.pairs, { ...opts, pool: pairs }) }));
}

/* ============================== Notes ============================== */
const STOP = new Set('the a an and or but if then than that this these those there their they them he she it its his her we you your our of to in on at by for with from as is are was were be been being have has had do does did not no so such can could will would should may might must also very more most less many much some any each every all both into onto over under about after before between during through while which who whom whose what when where why how one two three'.split(' '));
/** Sentences of a text (6 to 45 words), with what looks like a list marker removed. */
export function sentencesOf(text) {
  return str(text).replace(/\r/g, '').split(/\n{2,}|(?<=[.!?])\s+(?=[A-Z0-9“"‘'(])|\n(?=\s*(?:[-*•]|\d+[.)])\s)/)
    .map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim())
    .filter((x) => { const n = x.split(' ').length; return n >= 5 && n <= 45 && /[a-z]/i.test(x) && !/^(q|question|a|answer)\s*[:.)]/i.test(x); });
}
const isCap = (w) => /^\p{Lu}[\p{Ll}\p{M}'’-]{1,}$/u.test(w) && !STOP.has(w.toLowerCase());
function keyWord(sentence, capsElsewhere = new Set()) {
  const words = sentence.split(/\s+/);
  const clean = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const num = words.map(clean).find((w) => /^\d[\d,.]*\d$|^\d+$/.test(w) && w.length <= 9);
  if (num) return { word: num, kind: 'number' };
  // names: runs of capitalised words ("Red Planet", "Neil Armstrong"); the first word only if it is capitalised mid-sentence somewhere too
  const runs = []; let run = [];
  words.forEach((raw, i) => { const w = clean(raw); const cap = isCap(w) && (i > 0 || capsElsewhere.has(w)); if (cap) run.push(w); if (!cap || /[,;:.!?)]$/.test(raw)) { if (run.length) runs.push(run.join(' ')); run = []; } });
  if (run.length) runs.push(run.join(' '));
  const proper = runs.filter((r) => r.length >= 3);
  if (proper.length) return { word: proper.sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length)[0], kind: 'name' };
  const long = words.map(clean).filter((w) => w.length >= 6 && !STOP.has(w.toLowerCase()) && /^\p{L}+$/u.test(w));
  if (long.length) return { word: long.sort((a, b) => b.length - a.length)[0], kind: 'word' };
  return null;
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Change one number a little, for a false statement (years by 1 to 20, other numbers up or down). */
function nudge(n, rand) {
  const v = +String(n).replace(/,/g, ''); if (!Number.isFinite(v)) return null;
  const year = /^\d{4}$/.test(n) && v > 1000 && v < 2200;
  const d = year ? ri(1, 20, rand) * (rand() < 0.5 ? -1 : 1) : v < 12 ? ri(1, 3, rand) * (rand() < 0.5 && v > 3 ? -1 : 1) : Math.max(1, Math.round(v * (0.2 + rand() * 0.5))) * (rand() < 0.5 ? -1 : 1);
  const w = v + d; return w > 0 && w !== v ? String(w) : null;
}
/**
 * Questions from notes: "Q: … A: …" lines become typed answers (or cards for long answers), "term: definition" lines
 * become choices, and sentences become fill-in-the-blank and true-or-false questions (the false ones change a number
 * or swap a name). Everything is marked "made" so the author checks it reads well.
 */
export function fromNotes(text, { count = 12, rand = Math.random } = {}) {
  const t = str(text); const out = [];
  // 1. question and answer lines
  const lines = t.split(/\r?\n/).map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const mq = lines[i].match(/^(?:q|question)\s*\d*\s*[:.)-]\s*(.+)$/i); if (!mq) continue;
    const ma = (lines[i + 1] || '').match(/^(?:a|answer)\s*\d*\s*[:.)-]\s*(.+)$/i); if (!ma) continue;
    const ans = ma[1].trim(); i++;
    out.push(ans.length <= 60 ? newQuestion('type', { prompt: mq[1].trim(), answers: [ans], made: true }) : newQuestion('flashcard', { prompt: mq[1].trim(), back: ans, made: true }));
  }
  // 2. "term: definition" lines
  const pairLines = lines.filter((l) => /^[^:–—-]{1,50}\s*(?::|\s[–—-])\s+\S/.test(l) && !/^(?:q|question|a|answer)\s*\d*\s*[:.)-]/i.test(l) && l.split(' ').length <= 40);
  if (pairLines.length >= 3) out.push(...fromPairs(readPairs(pairLines.join('\n')), { kinds: ['choice'], rand }).slice(0, Math.ceil(count / 3)));
  // 3. sentences
  const sents = sentencesOf(t.split(/\r?\n/).filter((l) => !/^(?:q|question|a|answer)\s*\d*\s*[:.)-]/i.test(l.trim()) && !pairLines.includes(l.trim())).join('\n'));
  const capsElsewhere = new Set(sents.flatMap((x) => x.split(/\s+/).slice(1).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')).filter(isCap)));
  const made = []; let tf = 0;
  for (const s of shuffle(sents, rand)) {
    const k = keyWord(s, capsElsewhere); if (!k) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(k.word)}(?=$|[^\\p{L}\\p{N}])`, 'u');
    // false statements only change a number: swapping names or words can make nonsense
    const wantTF = k.kind === 'number' && tf <= made.length / 2;
    if (wantTF) {
      const lie = rand() < 0.5; let shown = s;
      if (lie) { const other = nudge(k.word, rand); if (other) shown = s.replace(re, (m, pre) => pre + other); }
      made.push(newQuestion('truefalse', { prompt: shown, answer: shown === s, explain: shown === s ? '' : s, made: true })); tf++;
    } else if (re.test(s)) made.push(newQuestion('blanks', { text: s.replace(re, (m, pre) => `${pre}[${k.word}]`), made: true }));
  }
  out.push(...made);
  return out.slice(0, Math.max(count, out.length && count));
}

/* ============================== Math practice ============================== */
export const MATH_SETS = [
  { id: 'times', label: 'Times tables', desc: 'Multiplying, with the tables you choose.' },
  { id: 'divide', label: 'Dividing', desc: 'Sharing equally, with the tables you choose.' },
  { id: 'add', label: 'Adding', desc: 'Sums up to the limit you choose.' },
  { id: 'subtract', label: 'Taking away', desc: 'Differences up to the limit you choose.' },
  { id: 'mixed', label: 'All four (+ − × ÷)', desc: 'A mix of everything above.' },
  { id: 'missing', label: 'Missing numbers', desc: 'Like 7 + ? = 12.' },
  { id: 'fractions', label: 'Fractions', desc: 'Parts of amounts, adding, simplest form, bigger or smaller.' },
  { id: 'percent', label: 'Percentages', desc: 'Like 25% of 80.' },
  { id: 'round', label: 'Rounding', desc: 'To the nearest 10, 100 or whole number.' },
  { id: 'time', label: 'Telling the time', desc: 'Read a clock face.' },
];
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const frac = (n, d) => `${n}/${d}`;
function numQ(prompt, answer, style, rand, { wrong = [], text, unit, explain } = {}) {
  if (style === 'choice' || (style === 'mixed' && rand() < 0.5)) {
    const right = text || fmtNumber(answer);
    const near = uniq([...wrong.map((w) => (typeof w === 'number' ? fmtNumber(w) : w)), fmtNumber(answer + 1), fmtNumber(answer - 1), fmtNumber(answer + 10), fmtNumber(answer * 2)].filter((w) => w !== right && !/^-/.test(w)));
    return choiceQ(prompt, right + (unit ? ' ' + unit : ''), pickN(near.slice(0, 5), 3, rand).map((w) => w + (unit ? ' ' + unit : '')), { explain, made: undefined });
  }
  return newQuestion('number', { prompt, answer, text: text || undefined, unit: unit || '', explain });
}
/**
 * A set of math questions. style: 'type' (type the number), 'choice' (pick from four) or 'mixed'.
 * max: the largest number for adding and taking away; tables: which times tables to use.
 */
export function mathSet(id, { count = 10, max = 20, tables = [2, 3, 4, 5, 10], style = 'mixed', rand = Math.random } = {}) {
  const T = arr(tables).filter((n) => n >= 1 && n <= 20); if (!T.length) T.push(2, 5, 10);
  const out = []; const seen = new Set(); let guard = 0;
  const push = (q) => { const k = q.prompt + '|' + (q.text || '') + '|' + (q.choices ? q.choices.find((c) => q.answer.includes(c.id))?.text : q.answer); if (seen.has(k)) return; seen.add(k); for (const key of Object.keys(q)) if (q[key] === undefined) delete q[key]; out.push(q); };
  while (out.length < count && guard++ < count * 40) {
    const kind = id === 'mixed' ? ['times', 'divide', 'add', 'subtract'][ri(0, 3, rand)] : id;
    switch (kind) {
      case 'times': { const a = T[ri(0, T.length - 1, rand)], b = ri(1, 12, rand); push(numQ(`${a} × ${b} = ?`, a * b, style, rand, { wrong: [a * (b + 1), a * (b - 1), (a + 1) * b, a + b] })); break; }
      case 'divide': { const a = T[ri(0, T.length - 1, rand)], b = ri(1, 12, rand); push(numQ(`${a * b} ÷ ${a} = ?`, b, style, rand, { wrong: [b + 1, b - 1, a, b * 2] })); break; }
      case 'add': { const m = Math.max(4, max); const a = ri(1, m - 1, rand), b = ri(1, m - a, rand); push(numQ(`${a} + ${b} = ?`, a + b, style, rand, { wrong: [a + b + 1, a + b - 1, a + b + 10, Math.abs(a - b)] })); break; }
      case 'subtract': { const m = Math.max(4, max); const a = ri(2, m, rand), b = ri(1, a - 1, rand); push(numQ(`${a} − ${b} = ?`, a - b, style, rand, { wrong: [a - b + 1, a - b - 1, a + b, a - b + 10] })); break; }
      case 'missing': {
        if (rand() < 0.5) { const m = Math.max(6, max); const a = ri(1, m - 2, rand), b = ri(1, m - a, rand); push(newQuestion('number', { prompt: `${a} + ? = ${a + b}`, answer: b })); }
        else { const a = T[ri(0, T.length - 1, rand)], b = ri(2, 12, rand); push(newQuestion('number', { prompt: `? × ${a} = ${a * b}`, answer: b })); }
        break;
      }
      case 'fractions': {
        const k = ri(0, 3, rand);
        if (k === 0) { const d = [2, 3, 4, 5, 10][ri(0, 4, rand)], n = ri(1, d - 1, rand), whole = d * ri(2, 10, rand); push(numQ(`What is ${frac(n, d)} of ${whole}?`, (whole / d) * n, style, rand, { wrong: [whole / d, whole - (whole / d) * n, (whole / d) * (n + 1)] })); }
        else if (k === 1) { const d = [3, 4, 5, 6, 8, 10][ri(0, 5, rand)], a = ri(1, d - 2, rand), b = ri(1, d - a - 1, rand); const g = gcd(a + b, d); push(newQuestion('number', { prompt: `${frac(a, d)} + ${frac(b, d)} = ?`, answer: (a + b) / d, text: frac((a + b) / g, d / g), explain: `Add the tops and keep the bottom: ${frac(a + b, d)}${g > 1 ? ` = ${frac((a + b) / g, d / g)}` : ''}.` })); }
        else if (k === 2) {
          const d0 = [2, 3, 4, 5][ri(0, 3, rand)], n0 = ri(1, d0 - 1, rand); if (gcd(n0, d0) !== 1) break; const m = ri(2, 4, rand);
          const right = frac(n0, d0); const others = uniq([frac(n0 + 1, d0), frac(n0, d0 + 1), frac(Math.max(1, n0 - 1), d0), frac(n0 * 2, d0 * 3), frac(d0 - n0, d0)].filter((x) => { const [a, b] = x.split('/').map(Number); return a > 0 && a < b && Math.abs(a / b - n0 / d0) > 1e-9; }));
          if (others.length < 3) break;
          push(choiceQ(`Which is ${frac(n0 * m, d0 * m)} in its simplest form?`, right, pickN(others, 3, rand), { explain: `Divide the top and the bottom by ${m}.` }));
        } else { const a = [frac(1, 2), frac(1, 3), frac(2, 3), frac(1, 4), frac(3, 4), frac(2, 5), frac(3, 5), frac(5, 8), frac(3, 10)]; const [x, y] = pickN(a, 2, rand); const vx = eval1(x), vy = eval1(y); if (vx === vy) break; push(newQuestion('truefalse', { prompt: `${x} is bigger than ${y}.`, answer: vx > vy })); }
        break;
      }
      case 'percent': { const p = [10, 20, 25, 50, 75, 5, 30][ri(0, 6, rand)]; const base = p === 25 || p === 75 ? 4 * ri(2, 25, rand) : p === 5 ? 20 * ri(1, 10, rand) : 10 * ri(1, 20, rand); push(numQ(`${p}% of ${base} = ?`, (base * p) / 100, style, rand, { wrong: [base / p, base - (base * p) / 100, (base * p) / 10] })); break; }
      case 'round': {
        const k = ri(0, 2, rand);
        if (k === 0) { const v = ri(11, 999, rand); if (v % 10 === 0) break; push(numQ(`Round ${v} to the nearest 10.`, Math.round(v / 10) * 10, style, rand, { wrong: [Math.floor(v / 10) * 10 === Math.round(v / 10) * 10 ? Math.ceil(v / 10) * 10 : Math.floor(v / 10) * 10, Math.round(v / 100) * 100] })); }
        else if (k === 1) { const v = ri(101, 9999, rand); if (v % 100 === 0) break; push(numQ(`Round ${v} to the nearest 100.`, Math.round(v / 100) * 100, style, rand, { wrong: [Math.round(v / 10) * 10, Math.floor(v / 100) * 100 === Math.round(v / 100) * 100 ? Math.ceil(v / 100) * 100 : Math.floor(v / 100) * 100] })); }
        else { const v = ri(10, 999, rand) / 10; if (Number.isInteger(v) || Math.abs((v % 1) - 0.5) < 1e-9) break; push(numQ(`Round ${fmtNumber(v)} to the nearest whole number.`, Math.round(v), style, rand, { wrong: [Math.floor(v) === Math.round(v) ? Math.ceil(v) : Math.floor(v)] })); }
        break;
      }
      case 'time': {
        const hard = max > 20; const hh = ri(1, 12, rand), mm = hard ? ri(0, 11, rand) * 5 : [0, 15, 30, 45][ri(0, 3, rand)];
        const say = (h, m) => `${h}:${String(m).padStart(2, '0')}`;
        const swapped = mm % 5 === 0 && mm / 5 !== hh % 12 ? say(mm === 0 ? 12 : mm / 5, (hh % 12) * 5) : null;
        const wrong = uniq([say(hh === 12 ? 1 : hh + 1, mm), say(hh === 1 ? 12 : hh - 1, mm), swapped, say(hh, (mm + 30) % 60)].filter((x) => x && x !== say(hh, mm)));
        push(choiceQ('What time does the clock show?', say(hh, mm), pickN(wrong, 3, rand), { image: { src: clockSVG(hh, mm) } }));
        break;
      }
    }
  }
  return out;
}
const eval1 = (f) => { const [a, b] = f.split('/').map(Number); return a / b; };
const b64 = (s) => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'));
/** An analogue clock face as a picture (data URL). */
export function clockSVG(hh, mm) {
  const ang = (deg) => (deg - 90) * (Math.PI / 180); const pt = (deg, r) => [100 + r * Math.cos(ang(deg)), 100 + r * Math.sin(ang(deg))].map((v) => v.toFixed(1));
  let ticks = '', nums = '';
  for (let i = 0; i < 60; i++) { const big = i % 5 === 0; const [x1, y1] = pt(i * 6, big ? 80 : 84), [x2, y2] = pt(i * 6, 90); ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#334155" stroke-width="${big ? 3 : 1.2}" stroke-linecap="round"/>`; }
  for (let n = 1; n <= 12; n++) { const [x, y] = pt(n * 30, 66); nums += `<text x="${x}" y="${(+y + 7).toFixed(1)}" font-family="Arial, Helvetica, sans-serif" font-size="19" font-weight="700" text-anchor="middle" fill="#1e293b">${n}</text>`; }
  const hDeg = ((hh % 12) + mm / 60) * 30, mDeg = mm * 6; const [hx, hy] = pt(hDeg, 44), [mx, my] = pt(mDeg, 72);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="240" height="240"><circle cx="100" cy="100" r="94" fill="#ffffff" stroke="#1e293b" stroke-width="5"/>${ticks}${nums}<line x1="100" y1="100" x2="${hx}" y2="${hy}" stroke="#1e293b" stroke-width="7" stroke-linecap="round"/><line x1="100" y1="100" x2="${mx}" y2="${my}" stroke="#2563eb" stroke-width="4.5" stroke-linecap="round"/><circle cx="100" cy="100" r="6" fill="#1e293b"/></svg>`;
  return 'data:image/svg+xml;base64,' + b64(svg);
}

/* ============================== AI: prompts and readers ============================== */
const AUDIENCE = { young: 'young children aged 5 to 8: very short, simple words, friendly', kids: 'children aged 9 to 12: clear, simple sentences', teens: 'teenagers: clear and direct', adults: 'adults: clear and precise' };
export const audienceOf = (level) => AUDIENCE[level] || AUDIENCE.adults;
const LANG_NAMES = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', sv: 'Swedish', da: 'Danish', no: 'Norwegian', nb: 'Norwegian', fi: 'Finnish', pl: 'Polish', cs: 'Czech', tr: 'Turkish', el: 'Greek', ru: 'Russian', uk: 'Ukrainian', ar: 'Arabic', he: 'Hebrew', hi: 'Hindi', bn: 'Bengali', ur: 'Urdu', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', vi: 'Vietnamese', th: 'Thai', id: 'Indonesian', ms: 'Malay', sw: 'Swahili', fil: 'Filipino', ga: 'Irish', cy: 'Welsh', la: 'Latin', eo: 'Esperanto', ro: 'Romanian', hu: 'Hungarian', ca: 'Catalan', hr: 'Croatian', sr: 'Serbian', sk: 'Slovak', bg: 'Bulgarian' };
export const langName = (code) => LANG_NAMES[String(code || '').split('-')[0]] || String(code || 'English');
export const LANGS = Object.entries(LANG_NAMES).filter(([k]) => k !== 'nb').map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
const SHAPES = {
  choice: '{"type":"choice","prompt":"…","answer":"the right answer","wrong":["…","…","…"],"explain":"one short sentence why"}',
  multi: '{"type":"multi","prompt":"…","answers":["right","right"],"wrong":["…","…"],"explain":"…"}',
  truefalse: '{"type":"truefalse","prompt":"a statement","answer":true,"explain":"…"}',
  match: '{"type":"match","prompt":"Match …","pairs":[["left","right"],["left","right"],["left","right"],["left","right"]]}',
  type: '{"type":"type","prompt":"…","answers":["the answer","another accepted way to write it"],"explain":"…"}',
  blanks: '{"type":"blanks","text":"A sentence with the [missing] word in square brackets.","explain":"…"}',
  order: '{"type":"order","prompt":"Put … in order","items":["first","second","third","fourth"]}',
  words: '{"type":"words","prompt":"Translate: …","answer":"the whole sentence","extra":["a wrong word","a wrong word"]}',
  number: '{"type":"number","prompt":"…","answer":42,"unit":"","tolerance":0,"explain":"…"}',
  sort: '{"type":"sort","prompt":"Sort …","groups":{"Group A":["…","…"],"Group B":["…","…"]}}',
  flashcard: '{"type":"flashcard","front":"…","back":"…"}',
  open: '{"type":"open","prompt":"…","sample":"a short model answer"}',
};
export const AI_TYPES = Object.keys(SHAPES);
/** Question types that suit a subject when the author does not choose. */
export function typesFor(subject) {
  if (subject === 'language') return ['choice', 'match', 'words', 'type', 'blanks', 'truefalse'];
  if (subject === 'math') return ['number', 'choice', 'truefalse', 'order'];
  if (subject === 'history') return ['choice', 'order', 'truefalse', 'blanks', 'match'];
  if (subject === 'reading') return ['choice', 'blanks', 'sort', 'truefalse', 'type'];
  return ['choice', 'truefalse', 'match', 'blanks', 'type', 'order', 'sort'];
}
/**
 * The prompt for questions about a topic (or about pasted notes). course gives level, languages and subject.
 * avoid: question texts already in the lesson, so the AI writes new ones.
 */
export function questionsPrompt({ topic = '', notes = '', count = 8, types = [], course = {}, avoid = [] } = {}) {
  const ts = (types.length ? types : typesFor(course.subject)).filter((t) => SHAPES[t]);
  const lang = langName(course.lang || 'en'), target = course.target && course.target !== course.lang ? langName(course.target) : '';
  return [
    `Write ${count} quiz questions for a lesson${topic ? ` about: ${topic}` : ''}${course.title ? ` (course: ${course.title})` : ''}.`,
    notes ? `Base every question only on these notes:\n"""\n${String(notes).slice(0, 12000)}\n"""` : '',
    `Learners: ${audienceOf(course.level)}. Write the questions in ${lang}${target ? `; the course teaches ${target}, so answers, words to translate and sentences to build are in ${target}` : ''}.`,
    `Use a mix of these question types: ${ts.join(', ')}.`,
    'Rules: every fact must be correct (leave out anything you are not sure of); each question makes sense on its own; wrong answers are believable but clearly wrong; never use "all of the above" or "none of the above"; keep answers short; explanations are one friendly sentence.',
    avoid.length ? `Do not repeat these questions:\n${avoid.slice(0, 40).map((x) => '- ' + String(x).slice(0, 140)).join('\n')}` : '',
    `Reply with JSON only, in this shape: {"questions":[ … ]}. Each question is one of:\n${ts.map((t) => SHAPES[t]).join('\n')}`,
  ].filter(Boolean).join('\n\n');
}
/** Turn one question written in the short AI form (above) into a lesson question, or null. Also accepts our own form. */
export function fromCompact(o) {
  if (!o || typeof o !== 'object') return null;
  const type = String(o.type || o.t || '').toLowerCase().replace(/[^a-z]/g, '');
  const T = { choice: 'choice', multiplechoice: 'choice', mcq: 'choice', multi: 'multi', multiple: 'multi', checkbox: 'multi', truefalse: 'truefalse', tf: 'truefalse', boolean: 'truefalse', match: 'match', matching: 'match', pairs: 'match', type: 'type', short: 'type', shortanswer: 'type', text: 'type', blanks: 'blanks', blank: 'blanks', cloze: 'blanks', fill: 'blanks', fillintheblank: 'blanks', order: 'order', ordering: 'order', sequence: 'order', words: 'words', sentence: 'words', build: 'words', number: 'number', numeric: 'number', numerical: 'number', sort: 'sort', categorize: 'sort', groups: 'sort', flashcard: 'flashcard', card: 'flashcard', open: 'open', essay: 'open', written: 'open', speak: 'speak', say: 'speak' }[type];
  if (!T) return null;
  const prompt = str(o.prompt ?? o.question ?? o.q ?? o.front ?? '').trim();
  const extra = { explain: str(o.explain ?? o.explanation ?? o.why ?? '').trim() || undefined, hint: str(o.hint ?? '').trim() || undefined, say: o.say ? str(o.say) : undefined, listen: o.listen ? true : undefined, image: o.image, audio: o.audio, exact: o.exact ? true : undefined, case: o.case ? true : undefined, accents: o.accents ? true : undefined, bank: o.bank ? true : undefined };
  let raw = null;
  const texts = (v) => arr(v).map((x) => (typeof x === 'object' && x ? str(x.text ?? x.answer ?? '') : str(x)).trim()).filter(Boolean);
  if (Array.isArray(o.choices) && o.choices.length && typeof o.choices[0] === 'object' && o.choices[0]?.id && Array.isArray(o.answer)) raw = { ...o, type: T }; // already our own form
  else switch (T) {
    case 'choice': case 'multi': {
      let right = T === 'multi' ? texts(o.answers ?? o.answer) : texts([o.answer ?? (o.answers || [])[0]]); let wrong = texts(o.wrong ?? o.incorrect ?? o.distractors ?? []);
      if (!wrong.length && Array.isArray(o.choices)) { // {choices:[…], answer: 1 or "text"}
        const ch = texts(o.choices); const idx = (v) => (typeof v === 'number' ? ch[v] : typeof v === 'string' && /^[A-H]$/.test(v) ? ch[v.charCodeAt(0) - 65] : str(v));
        right = (T === 'multi' ? arr(o.answers ?? o.answer) : [o.answer]).map(idx).filter(Boolean); wrong = ch.filter((c) => !right.some((r) => norm(r) === norm(c)));
      }
      if (!right.length) return null;
      const choices = shuffle([...right.map((t) => ({ id: rid('a'), text: t, r: 1 })), ...uniq(wrong, norm).filter((w) => !right.some((r) => norm(r) === norm(w))).slice(0, T === 'multi' ? 7 : 5).map((t) => ({ id: rid('a'), text: t }))]);
      raw = { type: T, prompt, choices: choices.map(({ id, text }) => ({ id, text })), answer: choices.filter((c) => c.r).map((c) => c.id) };
      break;
    }
    case 'truefalse': { const a = o.answer ?? o.correct ?? o.true; raw = { type: T, prompt, answer: a === true || /^(true|yes|t|y|1)$/i.test(str(a)) }; break; }
    case 'match': {
      const ps = Array.isArray(o.pairs) ? o.pairs.map((p) => (Array.isArray(p) ? { left: str(p[0]), right: str(p[1]) } : { left: str(p?.left ?? p?.a ?? p?.term ?? ''), right: str(p?.right ?? p?.b ?? p?.definition ?? '') })) : Object.entries(o.pairs || {}).map(([l, r]) => ({ left: l, right: str(r) }));
      raw = { type: T, prompt: prompt || 'Match the pairs', pairs: ps.filter((p) => p.left.trim() && p.right.trim()).slice(0, 8).map((p) => ({ id: rid('p'), left: p.left.trim(), right: p.right.trim() })) };
      break;
    }
    case 'type': raw = { type: T, prompt, answers: texts(o.answers ?? [o.answer]) }; break;
    case 'speak': raw = { type: T, prompt: prompt || 'Say it out loud', answer: str(o.answer ?? o.text ?? '') }; break;
    case 'blanks': { let text = str(o.text ?? o.sentence ?? ''); if (!/\[[^\]]+\]/.test(text) && o.answer && text.includes('___')) text = text.replace(/_{3,}/, `[${str(o.answer)}]`); raw = { type: T, prompt: str(o.prompt ?? ''), text, extra: texts(o.extra ?? []) }; break; }
    case 'order': raw = { type: T, prompt, items: texts(o.items ?? o.order ?? []).slice(0, 10).map((t) => ({ id: rid('i'), text: t })) }; break;
    case 'words': raw = { type: T, prompt, answer: str(o.answer ?? o.sentence ?? '').trim(), alts: texts(o.alts ?? []), extra: texts(o.extra ?? o.wrong ?? []).slice(0, 4) }; break;
    case 'number': { const v = typeof o.answer === 'number' ? o.answer : parseFloat(str(o.answer).replace(',', '.')); if (!Number.isFinite(v)) return null; raw = { type: T, prompt, answer: v, unit: str(o.unit ?? ''), tolerance: Math.abs(+o.tolerance || 0) }; break; }
    case 'sort': {
      const g = Array.isArray(o.groups) ? o.groups.map((x) => ({ name: str(x?.name ?? x?.group ?? ''), items: texts(x?.items ?? []) })) : Object.entries(o.groups || {}).map(([name, items]) => ({ name, items: texts(items) }));
      raw = { type: T, prompt: prompt || 'Put each one in its group', groups: g.filter((x) => x.name.trim() && x.items.length).slice(0, 5).map((x) => ({ id: rid('g'), name: x.name.trim(), items: x.items.slice(0, 8).map((t) => ({ id: rid('i'), text: t })) })) };
      break;
    }
    case 'flashcard': raw = { type: T, prompt: prompt || str(o.term ?? ''), back: str(o.back ?? o.answer ?? o.definition ?? '') }; break;
    case 'open': raw = { type: T, prompt, sample: str(o.sample ?? o.answer ?? '') }; break;
  }
  if (!raw) return null;
  return cleanQuestion({ ...raw, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) });
}
/** Find the JSON in a reply (fenced, wrapped in words, or a bare list). */
export function jsonIn(text) {
  const t = str(text).replace(/^\uFEFF/, '');
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i); const body = fence ? fence[1] : t;
  const order = [['{', '}'], ['[', ']']].sort((a, b) => { const x = body.indexOf(a[0]), y = body.indexOf(b[0]); return (x < 0 ? 1e9 : x) - (y < 0 ? 1e9 : y); });
  for (const [o, c] of order) { // whichever comes first: a list of questions, or an object holding one
    const i = body.indexOf(o), j = body.lastIndexOf(c); if (i < 0 || j <= i) continue;
    const chunk = body.slice(i, j + 1);
    try { return JSON.parse(chunk); } catch { /* try a looser read */ }
    try { return JSON.parse(chunk.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"').replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":')); } catch { /* next */ }
  }
  return null;
}
/** Questions from an AI reply. Each is cleaned, problem-free questions only, and marked ai (to be checked by a person). */
export function readQuestions(text) {
  const j = typeof text === 'string' ? jsonIn(text) : text; const list = Array.isArray(j) ? j : arr(j?.questions ?? j?.items ?? j?.quiz);
  return list.map(fromCompact).filter((q) => q && playableEnough(q)).map((q) => ({ ...q, ai: true }));
}
const playableEnough = (q) => { try { return !problems(q).some((p) => p.level === 'error'); } catch { return false; } };

/** The prompt for a course outline: units and lessons, each with what it should teach. */
export function outlinePrompt({ topic, course = {}, units = 3, lessons = 3, notes = '' } = {}) {
  return [
    `Plan a short course about: ${topic}.`,
    `Learners: ${audienceOf(course.level)}. Write in ${langName(course.lang || 'en')}${course.target && course.target !== course.lang ? `; the course teaches ${langName(course.target)}` : ''}.`,
    notes ? `Base it on these notes:\n"""\n${String(notes).slice(0, 12000)}\n"""` : '',
    `Make ${units} units with ${lessons} lessons each, from easy to harder. Each lesson teaches one small thing.`,
    `Reply with JSON only: {"title":"course title","desc":"one sentence","subject":"one of ${SUBJECTS.map((s) => s.id).join(', ')}","units":[{"title":"…","lessons":[{"title":"…","focus":"what exactly this lesson covers, in one sentence"}]}]}`,
  ].filter(Boolean).join('\n\n');
}
export function readOutline(text) {
  const j = typeof text === 'string' ? jsonIn(text) : text; if (!j || typeof j !== 'object') return null;
  const units = arr(j.units).map((u) => ({ title: str(u?.title).trim().slice(0, 140) || 'Unit', lessons: arr(u?.lessons).map((l) => (typeof l === 'string' ? { title: l.slice(0, 140), focus: '' } : { title: str(l?.title).trim().slice(0, 140) || 'Lesson', focus: str(l?.focus ?? l?.desc ?? '').trim().slice(0, 400) })).filter((l) => l.title).slice(0, 12) })).filter((u) => u.lessons.length).slice(0, 12);
  if (!units.length) return null;
  return { title: str(j.title).trim().slice(0, 140), desc: str(j.desc).trim().slice(0, 400), subject: subjectOf(j.subject).id, units };
}
/** Why an answer was wrong, in a sentence or two for the learner. */
export function explainPrompt({ q, given, expected, course = {} }) {
  return [`A learner answered a quiz question. Explain kindly, in two short sentences at most, why the right answer is right${given ? ' and what was wrong with theirs' : ''}. Do not repeat the question. Learners: ${audienceOf(course.level)}. Write in ${langName(course.lang || 'en')}.`,
    `Question:\n${questionText(q, { answers: false })}`, given ? `Their answer: ${String(given).slice(0, 500)}` : 'They did not answer.', `Right answer: ${String(expected).slice(0, 500)}`, 'Reply with the explanation only.'].join('\n\n');
}
/** Believable wrong answers for a multiple-choice question. Reply: a JSON list of strings. */
export function wrongAnswersPrompt(q, n = 3, course = {}) {
  const right = (q.choices || []).filter((c) => (q.answer || []).includes(c.id)).map((c) => c.text);
  const have = (q.choices || []).filter((c) => c.text && !(q.answer || []).includes(c.id)).map((c) => c.text);
  return [`Write ${n} wrong answers for this quiz question. They must be believable to someone who has not learned it yet, clearly wrong to someone who has, about as long as the right answer, and different from each other. Learners: ${audienceOf(course.level)}.`,
    `Question: ${q.prompt}`, `Right answer${right.length > 1 ? 's' : ''}: ${right.join('; ')}`, have.length ? `Already used (write different ones): ${have.join('; ')}` : '', 'Reply with a JSON list of strings only.'].filter(Boolean).join('\n\n');
}
export const readList = (text) => { const j = jsonIn(text); const list = Array.isArray(j) ? j : arr(j?.answers ?? j?.wrong ?? j?.list); return uniq(list.map((x) => str(typeof x === 'object' ? x?.text : x).trim()).filter(Boolean), norm).slice(0, 8); };
/** A hint that helps without giving the answer away. */
export function hintPrompt(q, course = {}) {
  return [`Write one short hint for this quiz question. It must help the learner think, without giving the answer away. Learners: ${audienceOf(course.level)}. Write in ${langName(course.lang || 'en')}.`, questionText(q, { answers: true }), 'Reply with the hint only.'].join('\n\n');
}
/** A one-sentence explanation shown after the answer. */
export function explanationPrompt(q, course = {}) {
  return [`Write one or two short, friendly sentences that explain the right answer to this quiz question. It is shown after the learner answers. Learners: ${audienceOf(course.level)}. Write in ${langName(course.lang || 'en')}.`, questionText(q, { answers: true }), 'Reply with the explanation only.'].join('\n\n');
}
/** Suggest a mark for a written answer, compared with the sample answer. Reply: {"score":0..1,"comment":"…"}. */
export function markPrompt({ q, answer, course = {} }) {
  return [`A teacher asked for a suggested mark for a learner's written answer. Compare it with the question and the sample answer. Be fair: spelling mistakes do not matter, the ideas do.`,
    `Question: ${q.prompt}`, q.sample ? `Sample answer: ${q.sample}` : '', `Learner's answer: ${String(answer).slice(0, 4000)}`, `Learners: ${audienceOf(course.level)}.`,
    'Reply with JSON only: {"score": a number from 0 to 1, "comment": "one sentence for the teacher"}'].filter(Boolean).join('\n\n');
}
export function readMark(text) { const j = jsonIn(text); const s = +j?.score; return Number.isFinite(s) ? { score: Math.max(0, Math.min(1, s)), comment: str(j?.comment).slice(0, 400) } : null; }

/** A plain-text summary of a lesson for the AI (what the author has so far). */
export function lessonSummary(lesson, { answers = true, max = 30 } = {}) {
  const qs = lesson.questions.slice(0, max).map((q, i) => `${i + 1}. ${questionText(q, { answers })}`);
  return `Lesson “${lesson.title}”, ${lesson.questions.length} question${lesson.questions.length === 1 ? '' : 's'}${lesson.settings?.mode === 'test' ? ' (a test)' : ''}:\n${qs.join('\n') || '(no questions yet)'}${lesson.questions.length > max ? `\n… and ${lesson.questions.length - max} more` : ''}`;
}
export { TYPES, LEVELS, blanksOf };
