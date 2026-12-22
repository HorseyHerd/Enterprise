// AI help for PDFs. Everything here also works without any AI model: a quick summary picked from the document's own
// sentences, dates/amounts/contacts found in the text, and the passages that best match a question. When a model
// is set up, it writes the summary or answer from those passages and cites the pages it used.

const STOP = new Set('a an and are as at be been but by can could did do does for from had has have he her his i if in into is it its may me more most my no not of on or our out so such than that the their them then there these they this to too us was we were what when where which while who why will with would you your shall must also any all each other some only over under about after before between both during through upon very per via page pages'.split(' '));
const words = (s) => (s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).map((w) => w.replace(/['’]s$/, ''));
const terms = (s) => words(s).filter((w) => w.length > 2 && !STOP.has(w));

/** Splits page text into sentences: [{text, page}] */
export function sentences(pages) {
  const out = [];
  pages.forEach((t, p) => {
    const flat = t.replace(/-\n(?=\p{Ll})/gu, '').replace(/\s*\n\s*/g, (m) => (/\n\s*\n/.test(m) ? '\n' : ' ')).replace(/[ \t]+/g, ' ');
    for (const para of flat.split('\n')) for (const s of para.match(/[^.!?]+(?:[.!?]+["”’)]?|$)/g) || []) { const x = s.trim(); if (x.length > 25 && /\p{L}/u.test(x)) out.push({ text: x, page: p }); }
  });
  return out;
}

/** Picks the sentences that best represent the document (TextRank-like scoring), in reading order. */
export function quickSummary(pages, max = 7) {
  const sents = sentences(pages); if (!sents.length) return [];
  const df = new Map(); const tfs = sents.map((s) => { const tf = new Map(); for (const w of terms(s.text)) tf.set(w, (tf.get(w) || 0) + 1); for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1); return tf; });
  const N = sents.length; const idf = (w) => Math.log(1 + N / (df.get(w) || 1));
  const vec = tfs.map((tf) => { const v = new Map(); let n = 0; for (const [w, c] of tf) { const x = (1 + Math.log(c)) * idf(w); v.set(w, x); n += x * x; } return { v, n: Math.sqrt(n) || 1 }; });
  const docV = new Map(); for (const { v } of vec) for (const [w, x] of v) docV.set(w, (docV.get(w) || 0) + x);
  let dn = 0; for (const x of docV.values()) dn += x * x; dn = Math.sqrt(dn) || 1;
  const scored = sents.map((s, i) => {
    let dot = 0; for (const [w, x] of vec[i].v) dot += x * (docV.get(w) || 0);
    const len = s.text.split(' ').length; const lenPenalty = len < 8 ? 0.6 : len > 45 ? 0.75 : 1;
    const early = 1 + 0.25 * Math.max(0, 1 - i / Math.max(8, N * 0.1));
    const numbers = /\d/.test(s.text) ? 1.08 : 1;
    return { ...s, i, score: (dot / (vec[i].n * dn)) * lenPenalty * early * numbers };
  }).sort((a, b) => b.score - a.score);
  const picked = [];
  for (const s of scored) {
    if (picked.length >= max) break;
    const sv = vec[s.i].v; const dup = picked.some((p) => { let dot = 0; for (const [w, x] of sv) dot += x * (vec[p.i].v.get(w) || 0); return dot / (vec[s.i].n * vec[p.i].n) > 0.5; });
    if (!dup) picked.push(s);
  }
  return picked.sort((a, b) => a.i - b.i).map(({ text, page }) => ({ text, page }));
}

const MONTHS = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const FACTS = [
  ['dates', 'Dates', new RegExp(`\\b(?:${MONTHS}\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}|\\d{1,2}(?:st|nd|rd|th)? ${MONTHS},? \\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4})\\b`, 'gi')],
  ['money', 'Amounts', /(?:[$€£¥₹]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand|[kKmM]))?|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|dollars|euros|pounds)\b)/g],
  ['percent', 'Percentages', /\b\d+(?:\.\d+)?\s?%/g],
  ['emails', 'Email addresses', /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g],
  ['phones', 'Phone numbers', /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g],
  ['links', 'Web addresses', /\bhttps?:\/\/[^\s)]+|\bwww\.[^\s)]+/gi],
];
/** Dates, amounts, percentages, emails, phone numbers and links, each with its pages and a bit of context. */
export function keyFacts(pages, { deadlines = true } = {}) {
  const out = {}; for (const [k, label] of FACTS) out[k] = { label, items: [] };
  const seen = new Map();
  pages.forEach((t, p) => {
    const flat = t.replace(/\s+/g, ' ');
    for (const [k, , re] of FACTS) {
      re.lastIndex = 0; let m;
      while ((m = re.exec(flat))) {
        const v = m[0].replace(/[.,;:]+$/, ''); const key = k + '|' + v.toLowerCase();
        const ctx = flat.slice(Math.max(0, m.index - 70), m.index + v.length + 70).trim();
        if (seen.has(key)) { const it = seen.get(key); if (!it.pages.includes(p)) it.pages.push(p); continue; }
        const it = { value: v, pages: [p], context: ctx }; seen.set(key, it); out[k].items.push(it);
      }
    }
  });
  if (deadlines) {
    out.deadlines = { label: 'Deadlines and must-dos', items: [] };
    for (const s of sentences(pages)) if (/\b(?:deadline|due (?:by|on|date)|no later than|must (?:be )?(?:submit|sign|return|pay|complete|file)|expires?|by the end of|on or before)\b/i.test(s.text)) out.deadlines.items.push({ value: s.text.length > 220 ? s.text.slice(0, 217) + '…' : s.text, pages: [s.page], context: '' });
    out.deadlines.items = out.deadlines.items.slice(0, 12);
  }
  for (const k in out) out[k].items = out[k].items.slice(0, 40);
  return out;
}

/** Overlapping passages of about `size` words, each tagged with its page. */
export function chunks(pages, size = 170, overlap = 40) {
  const out = [];
  pages.forEach((t, p) => {
    const ws = t.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); if (!ws.length) return;
    for (let i = 0; i < ws.length; i += size - overlap) { out.push({ page: p, text: ws.slice(i, i + size).join(' ') }); if (i + size >= ws.length) break; }
  });
  return out;
}
/** BM25 search over passages: the k passages most relevant to the question. */
export function bestPassages(chs, question, k = 6) {
  const q = [...new Set(terms(question))]; if (!q.length || !chs.length) return [];
  const docs = chs.map((c) => terms(c.text)); const avg = docs.reduce((a, d) => a + d.length, 0) / docs.length || 1;
  const df = new Map(); for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) || 0) + 1);
  const N = docs.length, k1 = 1.4, b = 0.75;
  const phrase = question.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return chs.map((c, i) => {
    const tf = new Map(); for (const w of docs[i]) tf.set(w, (tf.get(w) || 0) + 1);
    let s = 0; for (const w of q) { const f = tf.get(w) || 0; if (!f) continue; const idf = Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5)); s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * docs[i].length / avg)); }
    if (phrase.length > 8 && c.text.toLowerCase().includes(phrase)) s *= 1.5;
    return { ...c, score: s };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

export function askPrompt(question, passages, name) {
  return `You answer questions about the PDF “${name}” using only the excerpts below. Cite the page for every fact like this: (p. 3). If the excerpts don’t contain the answer, say you couldn’t find it in the document. Be brief and clear.\n\n${passages.map((p) => `[Page ${p.page + 1}]\n${p.text}`).join('\n\n')}\n\nQuestion: ${question}\nAnswer:`;
}
export function summaryPrompt(text, name, { part, parts } = {}) {
  return `${parts > 1 ? `This is part ${part} of ${parts} of` : 'This is'} the PDF “${name}”. Write a clear summary for someone who hasn’t read it: start with one sentence on what it is, then up to 6 bullet points with the most important facts (names, dates, amounts, decisions, deadlines). Put the page in parentheses after each bullet, like (p. 4). Don’t add anything that isn’t in the text.\n\n${text}`;
}
export function combinePrompt(parts, name) { return `Combine these partial summaries of the PDF “${name}” into one clear summary: one opening sentence, then up to 8 bullet points with the most important facts, keeping the page references like (p. 4).\n\n${parts.join('\n\n')}`; }
/** Splits the document into parts small enough for the model, each with page markers. */
export function summaryParts(pages, maxChars = 9000) {
  const parts = []; let cur = '';
  pages.forEach((t, p) => { const block = `[Page ${p + 1}]\n${t.replace(/\s+\n/g, '\n').trim()}\n`; if (cur && cur.length + block.length > maxChars) { parts.push(cur); cur = ''; } cur += block.length > maxChars ? block.slice(0, maxChars) : block; });
  if (cur.trim()) parts.push(cur);
  return parts;
}
export function explainPrompt(kind, text, lang = '') {
  const t = text.slice(0, 4000);
  if (kind === 'explain') return `Explain this passage from a document in plain, simple words, in 2 to 4 sentences:\n\n“${t}”`;
  if (kind === 'simplify') return `Rewrite this passage so a 12-year-old could understand it. Keep every fact. Reply with only the rewrite.\n\n“${t}”`;
  if (kind === 'translate') return `Translate this passage into ${lang || 'English'}. Reply with only the translation.\n\n“${t}”`;
  if (kind === 'define') return `Briefly define the term “${t.slice(0, 80)}” as it would be meant in a document, in one or two sentences.`;
  return `Summarize this passage in 2 sentences:\n\n“${t}”`;
}
/** Makes "(p. 3)" style references into clickable parts: [{text} | {page}] */
export function citeParts(answer) {
  const out = []; let last = 0; const re = /\((?:p(?:age|p)?\.?\s*)(\d+)(?:\s*[-–,]\s*(\d+))?\)/gi; let m;
  while ((m = re.exec(answer))) { if (m.index > last) out.push({ text: answer.slice(last, m.index) }); out.push({ page: +m[1] - 1, label: m[0] }); last = m.index + m[0].length; }
  if (last < answer.length) out.push({ text: answer.slice(last) });
  return out;
}
