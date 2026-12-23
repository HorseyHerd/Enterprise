// Enterprise Learn: courses, units, lessons and questions. Making new ones, switching a question to another type,
// cleaning up anything read from a file or written by AI, and the lesson check (problems and tips for the author).
// No DOM: runs in tests and anywhere.
import { TYPES, TYPE_ORDER, rid, problems, norm, blanksOf, tilesOf, expectedText, parseNumber, fmtNumber } from './quiz.js';

export const SUBJECTS = [
  { id: 'language', label: 'Languages', icon: 'languages', color: '#0ea5e9' },
  { id: 'math', label: 'Math', icon: 'sigma', color: '#6366f1' },
  { id: 'science', label: 'Science', icon: 'orbit', color: '#10b981' },
  { id: 'geography', label: 'Geography', icon: 'compass', color: '#f59e0b' },
  { id: 'history', label: 'History', icon: 'hourglass', color: '#c2410c' },
  { id: 'reading', label: 'Reading and writing', icon: 'feather', color: '#ec4899' },
  { id: 'computers', label: 'Computers and coding', icon: 'code', color: '#14b8a6' },
  { id: 'arts', label: 'Arts and music', icon: 'palette', color: '#a855f7' },
  { id: 'health', label: 'Health and sport', icon: 'heart-pulse', color: '#ef4444' },
  { id: 'work', label: 'Work and training', icon: 'briefcase', color: '#64748b' },
  { id: 'other', label: 'Anything else', icon: 'lightbulb', color: '#eab308' },
];
export const subjectOf = (id) => SUBJECTS.find((s) => s.id === id) || SUBJECTS[SUBJECTS.length - 1];
export const LEVELS = [
  { id: 'young', label: 'Young children (5–8)' }, { id: 'kids', label: 'Children (9–12)' }, { id: 'teens', label: 'Teenagers' }, { id: 'adults', label: 'Adults' },
];
/** Lesson settings. mode: practice (feedback after each question) or test (feedback at the end). */
export const LESSON_DEFAULTS = { mode: 'practice', shuffle: false, shuffleChoices: true, retry: true, passMark: 70, timeLimit: 0, showAnswers: 'end', pick: 0 };
const LIM = { title: 140, prompt: 2000, text: 600, long: 4000, list: 60 };
const s = (v, max = LIM.text) => (v == null ? '' : String(v)).replace(/\u0000/g, '').slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : []);
export const safeColor = (c, fb = '#6366f1') => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : fb);

/* ============================== New things ============================== */
export function newCourse(title = 'Untitled course', { subject = 'other', level = 'adults', lang = 'en', target = '' } = {}) {
  const sub = subjectOf(subject); const now = Date.now();
  return { id: rid('c'), v: 1, title: s(title, LIM.title) || 'Untitled course', desc: '', subject: sub.id, color: sub.color, level, lang, target, created: now, updated: now, units: [newUnit('Unit 1')] };
}
export function newUnit(title = 'New unit') { return { id: rid('u'), title: s(title, LIM.title), lessons: [newLesson('Lesson 1')] }; }
export function newLesson(title = 'New lesson', settings = {}) { return { id: rid('l'), title: s(title, LIM.title), desc: '', settings: { ...LESSON_DEFAULTS, ...settings }, questions: [] }; }
const choice = (text = '') => ({ id: rid('a'), text });
const item = (text = '') => ({ id: rid('i'), text });
/** A new question of a type, ready to fill in. */
export function newQuestion(type = 'choice', init = {}) {
  const q = { id: rid('q'), type, prompt: '', points: 1 };
  switch (type) {
    case 'choice': { q.choices = [choice(), choice(), choice(), choice()]; q.answer = [q.choices[0].id]; break; }
    case 'multi': { q.choices = [choice(), choice(), choice(), choice()]; q.answer = []; break; }
    case 'truefalse': q.answer = true; break;
    case 'match': q.pairs = [0, 1, 2].map(() => ({ id: rid('p'), left: '', right: '' })); break;
    case 'type': q.answers = ['']; break;
    case 'blanks': q.text = ''; q.extra = []; break;
    case 'order': q.items = [item(), item(), item(), item()]; break;
    case 'words': q.answer = ''; q.extra = []; break;
    case 'number': q.answer = ''; q.tolerance = 0; q.unit = ''; break;
    case 'sort': q.groups = [{ id: rid('g'), name: '', items: [item(), item()] }, { id: rid('g'), name: '', items: [item(), item()] }]; break;
    case 'hotspot': q.image = null; q.targets = []; break;
    case 'flashcard': q.back = ''; break;
    case 'open': q.sample = ''; break;
    case 'speak': q.answer = ''; q.alts = []; break;
  }
  return Object.assign(q, init);
}

/** Switch a question to another type, keeping what carries over (the text, the right answer, the choices…). */
export function convertQuestion(q, type) {
  if (q.type === type) return q;
  const n = newQuestion(type, { id: q.id, prompt: q.prompt || '', image: q.image || undefined, audio: q.audio || undefined, say: q.say || undefined, listen: q.listen || undefined, hint: q.hint || '', explain: q.explain || '', points: q.points ?? 1 });
  const right = expectedText(q).split('\n')[0];
  const isChoice = (t) => t === 'choice' || t === 'multi';
  if (isChoice(q.type) && isChoice(type)) { n.choices = q.choices.map((c) => ({ ...c })); n.answer = type === 'choice' ? (q.answer || []).slice(0, 1) : [...(q.answer || [])]; if (type === 'choice' && !n.answer.length && n.choices[0]) n.answer = [n.choices[0].id]; }
  else if (isChoice(type) && q.type === 'truefalse') { n.choices = [choice('True'), choice('False')]; n.answer = [n.choices[q.answer ? 0 : 1].id]; }
  else if (isChoice(type) && ['type', 'words', 'speak', 'number', 'flashcard'].includes(q.type) && right) { n.choices[0].text = right; n.answer = [n.choices[0].id]; }
  else if (['type', 'speak', 'flashcard', 'open', 'words'].includes(type) && right && !['hotspot', 'match', 'sort', 'order'].includes(q.type)) {
    if (type === 'type') n.answers = [right, ...(q.type === 'type' ? q.answers.slice(1) : [])]; else if (type === 'flashcard') n.back = right; else if (type === 'open') n.sample = right; else n.answer = right;
  }
  else if (type === 'number' && Number.isFinite(parseNumber(right))) { n.answer = parseNumber(right); }
  else if (type === 'order' && isChoice(q.type)) { n.items = q.choices.filter((c) => c.text).map((c) => ({ id: rid('i'), text: c.text })); }
  else if (type === 'match' && q.type === 'sort') { n.pairs = q.groups.flatMap((g) => g.items.filter((x) => x.text).map((x) => ({ id: rid('p'), left: x.text, right: g.name }))).slice(0, 8); }
  else if (type === 'sort' && q.type === 'match') { const by = new Map(); for (const p of q.pairs) { if (!p.right) continue; if (!by.has(p.right)) by.set(p.right, []); by.get(p.right).push(p.left); } if (by.size >= 2) n.groups = [...by].map(([name, l]) => ({ id: rid('g'), name, items: l.filter(Boolean).map((t) => item(t)) })); }
  else if (type === 'blanks' && ['type', 'speak'].includes(q.type) && right) { n.text = `${q.prompt || ''} [${right}]`.trim(); n.prompt = ''; }
  return n;
}

/* ============================== Copies with fresh ids ============================== */
export function cloneQuestion(q) {
  const c = JSON.parse(JSON.stringify(q)); c.id = rid('q'); const map = new Map();
  const re = (o, p) => { const id = rid(p); map.set(o.id, id); o.id = id; };
  c.choices?.forEach((x) => re(x, 'a')); if (c.answer && Array.isArray(c.answer)) c.answer = c.answer.map((id) => map.get(id) || id);
  c.pairs?.forEach((x) => re(x, 'p')); c.items?.forEach((x) => re(x, 'i')); c.groups?.forEach((g) => { re(g, 'g'); g.items?.forEach((x) => re(x, 'i')); });
  return c;
}
export function cloneLesson(l) { const c = JSON.parse(JSON.stringify(l)); c.id = rid('l'); c.questions = l.questions.map(cloneQuestion); return c; }
export function cloneCourse(course) {
  const c = JSON.parse(JSON.stringify(course)); c.id = rid('c'); c.created = c.updated = Date.now();
  c.units = course.units.map((u) => ({ ...JSON.parse(JSON.stringify(u)), id: rid('u'), lessons: u.lessons.map(cloneLesson) }));
  return c;
}

/* ============================== Cleaning up what comes from a file or an AI ============================== */
const imgRef = (v) => (v && typeof v === 'object' && (typeof v.asset === 'string' || (typeof v.src === 'string' && /^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(v.src))) ? (v.asset ? { asset: s(v.asset, 80) } : { src: v.src.slice(0, 3e6) }) : undefined);
const audioRef = (v) => (v && typeof v === 'object' && (typeof v.asset === 'string' || (typeof v.src === 'string' && /^data:audio\//i.test(v.src))) ? (v.asset ? { asset: s(v.asset, 80) } : { src: v.src.slice(0, 8e6) }) : undefined);
const idOk = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : rid(p));

/** Make a question safe and complete: known type, text limits, ids, the fields its type needs. Returns null if it cannot be used. */
export function cleanQuestion(raw) {
  if (!raw || typeof raw !== 'object' || !TYPES[raw.type]) return null;
  const q = newQuestion(raw.type, { id: idOk(raw.id, 'q') });
  q.prompt = s(raw.prompt, LIM.prompt); q.points = Math.max(0, Math.min(100, Number.isFinite(+raw.points) ? +raw.points : 1));
  for (const k of ['hint', 'explain']) if (raw[k]) q[k] = s(raw[k], LIM.long);
  if (raw.say) q.say = s(raw.say, LIM.text); if (raw.listen) q.listen = true;
  const im = imgRef(raw.image); if (im) q.image = im; const au = audioRef(raw.audio); if (au) q.audio = au;
  if (+raw.time > 0) q.time = Math.min(600, Math.round(+raw.time));
  for (const k of ['exact', 'case', 'accents', 'bank', 'ai', 'made']) if (raw[k]) q[k] = true;
  switch (q.type) {
    case 'choice': case 'multi': {
      q.choices = arr(raw.choices).slice(0, 10).map((c) => (typeof c === 'string' ? choice(s(c)) : { id: idOk(c?.id, 'a'), text: s(c?.text), ...(imgRef(c?.image) ? { image: imgRef(c.image) } : {}) }));
      const ids = new Set(q.choices.map((c) => c.id)); q.answer = arr(raw.answer).filter((id) => ids.has(id));
      if (q.type === 'choice') q.answer = q.answer.slice(0, 1);
      break;
    }
    case 'truefalse': q.answer = raw.answer === true || raw.answer === 'true'; break;
    case 'match': q.pairs = arr(raw.pairs).slice(0, 12).map((p) => ({ id: idOk(p?.id, 'p'), left: s(p?.left), right: s(p?.right), ...(imgRef(p?.image) ? { image: imgRef(p.image) } : {}) })); break;
    case 'type': q.answers = arr(raw.answers).map((a) => s(a)).filter((a) => a.trim()).slice(0, 20); if (!q.answers.length) q.answers = ['']; break;
    case 'blanks': q.text = s(raw.text, LIM.long); q.extra = arr(raw.extra).map((w) => s(w, 80)).filter((w) => w.trim()).slice(0, 12); break;
    case 'order': q.items = arr(raw.items).slice(0, 12).map((x) => (typeof x === 'string' ? item(s(x)) : { id: idOk(x?.id, 'i'), text: s(x?.text) })); break;
    case 'words': q.answer = s(raw.answer); q.alts = arr(raw.alts).map((a) => s(a)).filter((a) => a.trim()).slice(0, 10); q.extra = arr(raw.extra).map((w) => s(w, 60)).filter((w) => w.trim()).slice(0, 8); break;
    case 'number': { const v = typeof raw.answer === 'number' ? raw.answer : parseNumber(raw.answer); q.answer = Number.isFinite(v) ? v : ''; q.tolerance = Math.abs(+raw.tolerance || 0); q.unit = s(raw.unit, 30); if (raw.text) q.text = s(raw.text, 40); break; }
    case 'sort': q.groups = arr(raw.groups).slice(0, 6).map((g) => ({ id: idOk(g?.id, 'g'), name: s(g?.name, 120), items: arr(g?.items).slice(0, 20).map((x) => (typeof x === 'string' ? item(s(x)) : { id: idOk(x?.id, 'i'), text: s(x?.text) })) })); break;
    case 'hotspot': q.targets = arr(raw.targets).slice(0, 8).map((t) => ({ x: clamp01(+t?.x), y: clamp01(+t?.y), w: clamp01(+t?.w), h: clamp01(+t?.h) })).filter((t) => t.w > 0 && t.h > 0); break;
    case 'flashcard': q.back = s(raw.back, LIM.long); { const b = imgRef(raw.backImage); if (b) q.backImage = b; } break;
    case 'open': q.sample = s(raw.sample, LIM.long); if (+raw.words > 0) q.words = Math.min(2000, Math.round(+raw.words)); break;
    case 'speak': q.answer = s(raw.answer); q.alts = arr(raw.alts).map((a) => s(a)).filter((a) => a.trim()).slice(0, 10); break;
  }
  return q;
}
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
export function cleanLesson(raw) {
  const l = newLesson(s(raw?.title, LIM.title) || 'Lesson'); l.id = idOk(raw?.id, 'l'); l.desc = s(raw?.desc, LIM.long);
  const st = raw?.settings || {}; l.settings = { ...LESSON_DEFAULTS };
  if (st.mode === 'test') l.settings.mode = 'test';
  for (const k of ['shuffle', 'shuffleChoices', 'retry']) if (typeof st[k] === 'boolean') l.settings[k] = st[k];
  if (Number.isFinite(+st.passMark)) l.settings.passMark = Math.max(0, Math.min(100, +st.passMark));
  if (+st.timeLimit > 0) l.settings.timeLimit = Math.min(600, +st.timeLimit);
  if (+st.pick > 0) l.settings.pick = Math.min(500, Math.round(+st.pick));
  if (st.showAnswers === 'never') l.settings.showAnswers = 'never';
  l.questions = arr(raw?.questions).slice(0, 500).map(cleanQuestion).filter(Boolean);
  return l;
}
export function cleanCourse(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const c = newCourse(s(raw.title, LIM.title) || 'Untitled course', { subject: subjectOf(raw.subject).id });
  c.id = idOk(raw.id, 'c'); c.desc = s(raw.desc, LIM.long); c.color = safeColor(raw.color, c.color);
  c.level = LEVELS.some((l) => l.id === raw.level) ? raw.level : 'adults';
  c.lang = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(raw.lang || '') ? raw.lang : 'en';
  c.target = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(raw.target || '') ? raw.target : '';
  if (raw.readAloud) c.readAloud = true;
  c.created = Number.isFinite(+raw.created) ? +raw.created : Date.now(); c.updated = Date.now();
  c.units = arr(raw.units).slice(0, 60).map((u) => ({ id: idOk(u?.id, 'u'), title: s(u?.title, LIM.title) || 'Unit', lessons: arr(u?.lessons).slice(0, 80).map(cleanLesson) }));
  if (!c.units.length) c.units = [newUnit('Unit 1')];
  // ids must be unique across the course (progress and results are kept by id)
  const seen = new Set(); const fresh = (o, p) => { if (seen.has(o.id)) o.id = rid(p); seen.add(o.id); };
  for (const u of c.units) { fresh(u, 'u'); for (const l of u.lessons) { fresh(l, 'l'); for (const q of l.questions) fresh(q, 'q'); } }
  return c;
}

/* ============================== Finding things ============================== */
export const allLessons = (course) => course.units.flatMap((u) => u.lessons.map((l) => ({ unit: u, lesson: l })));
export const lessonById = (course, id) => allLessons(course).find((x) => x.lesson.id === id) || null;
export function questionById(course, id) { for (const u of course.units) for (const l of u.lessons) { const q = l.questions.find((x) => x.id === id); if (q) return { unit: u, lesson: l, q }; } return null; }
export function courseStats(course) { const ls = allLessons(course); return { units: course.units.length, lessons: ls.length, questions: ls.reduce((n, x) => n + x.lesson.questions.length, 0) }; }
/** The lesson after this one (crossing into the next unit), or null at the end of the course. */
export function nextLesson(course, id) { const ls = allLessons(course); const i = ls.findIndex((x) => x.lesson.id === id); return i >= 0 && i + 1 < ls.length ? ls[i + 1] : null; }
/** Pictures and sounds a course uses (asset ids), for saving it as a file or a web page. */
export function assetIds(course) {
  const ids = new Set(); const add = (r) => { if (r?.asset) ids.add(r.asset); };
  for (const { lesson } of allLessons(course)) for (const q of lesson.questions) { add(q.image); add(q.audio); add(q.backImage); q.choices?.forEach((c) => add(c.image)); q.pairs?.forEach((p) => add(p.image)); }
  return [...ids];
}

/* ============================== The lesson check ============================== */
/**
 * Problems and tips for a lesson's author: [{level: 'error' | 'warn' | 'tip', text, qid?}]. Errors keep a question out of
 * play; warnings are likely mistakes; tips make a better quiz (right answers always in the same place, giveaways…).
 */
export function checkLesson(lesson) {
  const out = []; const qs = lesson.questions;
  if (!qs.length) { out.push({ level: 'error', text: 'This lesson has no questions yet.' }); return out; }
  qs.forEach((q, i) => {
    const n = `Question ${i + 1}`;
    for (const p of problems(q)) out.push({ level: p.level, text: `${n}: ${p.text}`, qid: q.id });
    if (q.ai) out.push({ level: 'warn', text: `${n} was written by AI and nobody has checked it yet. Read it, then click “Looks right”.`, qid: q.id });
    else if (q.made) out.push({ level: 'warn', text: `${n} was made automatically. Check that it reads well, then click “Looks right”.`, qid: q.id });
    if ((q.type === 'choice' || q.type === 'multi') && q.choices?.length > 2) {
      const right = new Set(q.answer || []); const r = q.choices.filter((c) => right.has(c.id) && c.text), w = q.choices.filter((c) => !right.has(c.id) && c.text);
      if (q.type === 'choice' && r.length === 1 && w.length >= 2) { const avg = w.reduce((a, c) => a + c.text.length, 0) / w.length; if (r[0].text.length >= 24 && r[0].text.length > avg * 1.8) out.push({ level: 'tip', text: `${n}: the right answer is much longer than the others, which gives it away.`, qid: q.id }); }
      if (lesson.settings.shuffleChoices && q.choices.some((c) => /\b(all|none|both) of the (above|answers)\b/i.test(c.text || ''))) out.push({ level: 'tip', text: `${n}: answers are shuffled, so “…of the above” may not come last. Turn off Shuffle answers or reword it.`, qid: q.id });
    }
  });
  const seen = new Map(); qs.forEach((q, i) => { const k = q.type + '|' + norm(q.prompt || q.text) + '|' + norm(expectedText(q)); if (norm(q.prompt || q.text) && seen.has(k)) out.push({ level: 'warn', text: `Questions ${seen.get(k) + 1} and ${i + 1} are the same.`, qid: q.id }); else seen.set(k, i); });
  const ch = qs.filter((q) => q.type === 'choice' && q.answer?.length);
  if (!lesson.settings.shuffleChoices && ch.length >= 4) {
    const pos = ch.map((q) => q.choices.findIndex((c) => c.id === q.answer[0])); const counts = {}; pos.forEach((p) => { counts[p] = (counts[p] || 0) + 1; });
    const [top, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]; if (n / ch.length > 0.6) out.push({ level: 'tip', text: `The right answer is usually choice ${String.fromCharCode(65 + +top)}. Turn on Shuffle answers, or move some answers around.` });
  }
  const tf = qs.filter((q) => q.type === 'truefalse'); if (tf.length >= 5) { const t = tf.filter((q) => q.answer).length / tf.length; if (t > 0.8 || t < 0.2) out.push({ level: 'tip', text: `Almost every true-or-false answer is “${t > 0.5 ? 'True' : 'False'}”. Mix them so guessing doesn’t pay.` }); }
  if (lesson.settings.pick > qs.length) out.push({ level: 'tip', text: `The lesson asks ${lesson.settings.pick} questions but has only ${qs.length}; it will ask all of them.` });
  return out;
}
export const typeOrder = () => TYPE_ORDER.slice();
export { blanksOf, tilesOf, fmtNumber };
