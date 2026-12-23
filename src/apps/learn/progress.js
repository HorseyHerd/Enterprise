// Enterprise Learn: what each learner has done. Points (XP), a daily goal, the streak of days in a row, stars per
// lesson, and spaced review: every question a learner has seen comes back after 1, 2, 4, 8… days, sooner if it was
// missed, so it sticks. Several learners can share one computer (a family, a classroom). No DOM.

export const GOALS = [{ xp: 10, label: 'Relaxed' }, { xp: 20, label: 'Steady' }, { xp: 30, label: 'Keen' }, { xp: 50, label: 'Intense' }];
const BOX_DAYS = [0, 1, 2, 4, 8, 16, 32, 64];
const DAY = 864e5;
const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];

export const newProgress = () => ({ learners: [], active: null, by: {} });
/** A day as YYYY-MM-DD in the computer's own time zone. */
export function dayKey(t = Date.now()) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const prevDay = (key) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d - 1, 12).getTime()); };

export function addLearner(p, name) {
  const id = 'lr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const l = { id, name: String(name || 'Learner').trim().slice(0, 40) || 'Learner', color: COLORS[p.learners.length % COLORS.length], created: Date.now() };
  p.learners.push(l); p.by[id] = blankRecord(); if (!p.active) p.active = id; return l;
}
const blankRecord = () => ({ xp: 0, goal: 20, days: {}, streak: { n: 0, last: null, best: 0 }, lessons: {}, cards: {}, answered: 0, correct: 0, perfect: 0, runs: 0 });
/** The active learner (made on first use, called "Me"). */
export function activeLearner(p) {
  if (!p.learners.length) addLearner(p, 'Me');
  if (!p.learners.some((l) => l.id === p.active)) p.active = p.learners[0].id;
  return p.learners.find((l) => l.id === p.active);
}
export function recordOf(p, id = activeLearner(p).id) { if (!p.by[id]) p.by[id] = blankRecord(); const r = p.by[id]; r.streak ||= { n: 0, last: null, best: 0 }; r.cards ||= {}; r.lessons ||= {}; r.days ||= {}; return r; }

/** The streak as it stands today: still alive if the last day of practice was today or yesterday. */
export function streakNow(r, now = Date.now()) { const t = dayKey(now); const last = r.streak?.last; return last === t || last === prevDay(t) ? r.streak.n : 0; }
export const todayXP = (r, now = Date.now()) => r.days?.[dayKey(now)] || 0;
/** XP for each of the last n days (oldest first): [{day, xp}]. */
export function lastDays(r, n = 7, now = Date.now()) { const out = []; let k = dayKey(now); for (let i = 0; i < n; i++) { out.unshift({ day: k, xp: r.days?.[k] || 0 }); k = prevDay(k); } return out; }

/** Stars for a finished lesson: 1 for finishing, 2 from 80 % right, 3 from 95 %. */
export const starsFor = (accuracy) => (accuracy >= 0.95 ? 3 : accuracy >= 0.8 ? 2 : 1);

/**
 * Record a finished lesson (or review, or flashcards). answers: [{qid, correct, firstTry}] where firstTry is whether it
 * was right the first time it was asked. Returns what changed: {xp, stars, best, streak, goalMet, todayXP, goal, newBest}.
 */
export function recordRun(p, { lessonId, mode = 'practice', answers = [], now = Date.now() }) {
  const r = recordOf(p); const counted = answers.filter((a) => a.correct !== null && a.correct !== undefined);
  const right = counted.filter((a) => a.firstTry).length; const accuracy = counted.length ? right / counted.length : 1;
  let xp = 0;
  for (const a of counted) xp += mode === 'cards' ? (a.firstTry ? 4 : 1) : a.firstTry ? 10 : a.correct ? 5 : 1;
  const perfect = counted.length >= 3 && right === counted.length; if (perfect && mode !== 'cards') xp += 15;
  r.xp += xp; r.runs++; if (perfect) r.perfect++;
  r.answered += counted.length; r.correct += right;
  const today = dayKey(now); const before = r.days[today] || 0; r.days[today] = before + xp;
  // streak: a day counts once anything is finished on it
  if (r.streak.last !== today) { r.streak.n = r.streak.last === prevDay(today) ? r.streak.n + 1 : 1; r.streak.last = today; r.streak.best = Math.max(r.streak.best || 0, r.streak.n); }
  // spaced review
  for (const a of counted) {
    const c = r.cards[a.qid] || { box: 0, right: 0, wrong: 0 };
    if (a.firstTry) { c.box = Math.min(BOX_DAYS.length - 1, c.box + 1); c.right++; } else { c.box = c.box > 2 ? 1 : 0; c.wrong++; }
    c.last = now; c.due = now + BOX_DAYS[c.box] * DAY - 3600e3; // an hour early, so "tomorrow" means tomorrow morning too
    r.cards[a.qid] = c;
  }
  let stars = 0, best = accuracy, newBest = false;
  if (lessonId && (mode === 'practice' || mode === 'test')) {
    const L = r.lessons[lessonId] || { best: 0, stars: 0, runs: 0 };
    stars = starsFor(accuracy); newBest = accuracy > L.best || stars > L.stars;
    L.best = Math.max(L.best, accuracy); L.stars = Math.max(L.stars, stars); L.runs++; L.last = now; best = L.best;
    r.lessons[lessonId] = L;
  }
  return { xp, stars, best, accuracy, perfect, newBest, streak: r.streak.n, goal: r.goal, todayXP: r.days[today], goalMet: before < r.goal && r.days[today] >= r.goal };
}

/** Questions of a course due for review now (seen before, due date passed), most overdue first: [{lesson, q}]. */
export function dueQuestions(course, r, now = Date.now(), max = 20) {
  const out = [];
  for (const u of course.units) for (const l of u.lessons) for (const q of l.questions) { const c = r.cards?.[q.id]; if (c && c.due <= now && q.type !== 'open') out.push({ lesson: l, q, due: c.due, box: c.box }); }
  return out.sort((a, b) => a.box - b.box || a.due - b.due).slice(0, max);
}
/** How a course is going for a learner: {done, total, stars, maxStars, due, percent}. */
export function courseProgress(course, r, now = Date.now()) {
  let done = 0, total = 0, stars = 0;
  for (const u of course.units) for (const l of u.lessons) { if (!l.questions.length) continue; total++; const L = r.lessons?.[l.id]; if (L?.stars) { done++; stars += L.stars; } }
  return { done, total, stars, maxStars: total * 3, due: dueQuestions(course, r, now, 999).length, percent: total ? done / total : 0 };
}
/** A lesson's state for the course map: 'done' (with stars), 'open', 'locked' (when lessons open in order), and how many questions are due. */
export function lessonState(course, lesson, r, now = Date.now()) {
  const L = r.lessons?.[lesson.id]; const due = lesson.questions.filter((q) => { const c = r.cards?.[q.id]; return c && c.due <= now; }).length;
  if (L?.stars) return { state: 'done', stars: L.stars, best: L.best, due };
  if (course.inOrder) {
    const list = course.units.flatMap((u) => u.lessons).filter((l) => l.questions.length); const i = list.findIndex((l) => l.id === lesson.id);
    if (i > 0 && !r.lessons?.[list[i - 1].id]?.stars) return { state: 'locked', stars: 0, due: 0 };
  }
  return { state: 'open', stars: 0, due };
}
/** The lesson to continue with: the first one not done yet (or null when everything is done). */
export function continueLesson(course, r) {
  for (const u of course.units) for (const l of u.lessons) if (l.questions.length && !r.lessons?.[l.id]?.stars) return { unit: u, lesson: l };
  return null;
}

/** Milestones worth celebrating, earned or not: [{id, label, done}]. */
export function milestones(r, now = Date.now()) {
  const st = Math.max(streakNow(r, now), r.streak?.best || 0);
  return [
    { id: 'first', label: 'Finished a first lesson', done: r.runs > 0, icon: 'flag' },
    { id: 'perfect', label: 'A lesson with no mistakes', done: r.perfect > 0, icon: 'star' },
    { id: 'streak3', label: '3 days in a row', done: st >= 3, icon: 'flame' },
    { id: 'streak7', label: '7 days in a row', done: st >= 7, icon: 'flame' },
    { id: 'streak30', label: '30 days in a row', done: st >= 30, icon: 'flame' },
    { id: 'xp100', label: '100 XP', done: r.xp >= 100, icon: 'zap' },
    { id: 'xp1000', label: '1,000 XP', done: r.xp >= 1000, icon: 'zap' },
    { id: 'right100', label: '100 answers right', done: r.correct >= 100, icon: 'circle-check' },
    { id: 'right1000', label: '1,000 answers right', done: r.correct >= 1000, icon: 'trophy' },
  ];
}
