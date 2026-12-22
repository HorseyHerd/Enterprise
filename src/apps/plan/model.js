// Enterprise Plan: the data model. Plans hold columns, tasks, labels and people. Dates are local calendar days
// stored as 'YYYY-MM-DD' strings, so a task due on the 5th is due on the 5th in every time zone.
// Everything here is plain functions without the DOM, so it can be tested on its own.

export const PALETTE = ['#4f86ff', '#ff7a45', '#34c38f', '#e8467c', '#9b6bff', '#f7b93e', '#2bb3c0', '#ef5350', '#8d6e63', '#66bb6a', '#5c6bc0', '#ec407a'];
export const COL_COLORS = ['#8a94a6', '#4f86ff', '#f7b93e', '#9b6bff', '#2bb3c0', '#34c38f', '#ef5350', '#ff7a45'];
export const PRIORITIES = [
  { v: 0, name: 'No priority', short: 'None', color: '#8a94a6' },
  { v: 1, name: 'Low', short: 'Low', color: '#5aa2ff' },
  { v: 2, name: 'Medium', short: 'Medium', color: '#f7b93e' },
  { v: 3, name: 'High', short: 'High', color: '#ff7a45' },
  { v: 4, name: 'Urgent', short: 'Urgent', color: '#ff4d5e' },
];
let _n = 0;
export const uid = (p) => p + '_' + Date.now().toString(36) + (++_n).toString(36) + Math.random().toString(36).slice(2, 5);

/* ---------------- Dates ---------------- */
const pad = (n) => String(n).padStart(2, '0');
export const fmtD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (now = new Date()) => fmtD(now);
export function parseD(s) { if (!isDate(s)) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 86400000); // b - a, in days
export function addDays(s, n) { const d = parseD(s); d.setDate(d.getDate() + n); return fmtD(d); }
export function addMonths(s, n) { const d = parseD(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, daysInMonth(d.getFullYear(), d.getMonth()))); return fmtD(d); }
export const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
export const dow = (s) => parseD(s).getDay();
export const startOfWeek = (s, ws = 1) => addDays(s, -((dow(s) - ws + 7) % 7));
export const startOfMonth = (s) => s.slice(0, 8) + '01';
export const endOfMonth = (s) => { const d = parseD(s); return fmtD(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
export const minD = (...a) => a.filter(isDate).sort()[0] || null;
export const maxD = (...a) => a.filter(isDate).sort().pop() || null;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const monthName = (m, short = false) => (short ? MONTHS[m].slice(0, 3) : MONTHS[m]);
export const dayName = (d, short = false) => (short ? DAYS[d].slice(0, 3) : DAYS[d]);
/** "Today", "Tomorrow", "Fri", "Dec 30" or "Dec 30, 2027", relative to `now`. */
export function niceDate(s, now = today()) {
  if (!isDate(s)) return '';
  const n = diffDays(now, s); const d = parseD(s);
  if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return dayName(d.getDay(), true);
  return `${monthName(d.getMonth(), true)} ${d.getDate()}${d.getFullYear() !== parseD(now).getFullYear() ? ', ' + d.getFullYear() : ''}`;
}
export const longDate = (s) => { const d = parseD(s); return d ? `${dayName(d.getDay())}, ${monthName(d.getMonth())} ${d.getDate()}, ${d.getFullYear()}` : ''; };
export function niceTime(t) { if (!t) return ''; const [hh, mm] = t.split(':').map(Number); const ap = hh >= 12 ? 'PM' : 'AM'; return `${hh % 12 || 12}${mm ? ':' + pad(mm) : ''} ${ap}`; }
/** The first day of the week where the user lives: 0 = Sunday, 1 = Monday. */
export function localeWeekStart(lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US') {
  try { const loc = new Intl.Locale(lang); const wi = loc.getWeekInfo?.() || loc.weekInfo; if (wi?.firstDay) return wi.firstDay % 7; } catch { /* older engines */ }
  return /^(en-US|en-CA|en-PH|ja|ko|he|pt-BR|zh-TW|hi)/i.test(lang) ? 0 : 1;
}
/** Is the user's date order month/day (US) rather than day/month? */
export const monthFirst = (lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US') => /^en-(US|PH|CA)|^en$/i.test(lang);

/* ---------------- Plans ---------------- */
export function newPlan(name = 'Untitled plan', { cols, color, icon } = {}) {
  const p = {
    id: uid('pl'), name, color: color || '#4f86ff', icon: icon || 'kanban', created: Date.now(), updated: Date.now(),
    cols: [], tasks: [], labels: [], people: [], view: 'board', zoom: 'week', group: { board: 'none', list: 'col', timeline: 'none' }, sort: { key: 'order', dir: 1 },
    filter: { q: '', who: null, label: null, priority: 0, due: null, hideDone: false }, linkMove: true, critical: false,
  };
  for (const [i, c] of (cols || [['To do'], ['Doing'], ['Done', null, true]]).entries()) p.cols.push(newCol(c[0], c[1] || COL_COLORS[i % COL_COLORS.length], !!c[2]));
  return p;
}
export const newCol = (name, color = COL_COLORS[0], done = false) => ({ id: uid('col'), name, color, done, wip: 0 });
export function newTask(plan, o = {}) {
  const col = o.col && plan.cols.some((c) => c.id === o.col) ? o.col : firstOpenCol(plan)?.id || plan.cols[0]?.id;
  const t = {
    id: uid('tk'), title: (o.title || 'New task').trim(), notes: o.notes || '', col, priority: o.priority || 0, labels: o.labels || [], who: o.who || null,
    start: isDate(o.start) ? o.start : null, due: isDate(o.due) ? o.due : null, time: o.time || null, checklist: o.checklist || [], deps: o.deps || [],
    milestone: !!o.milestone, repeat: o.repeat || null, order: o.order ?? nextOrder(plan, col), created: Date.now(), updated: Date.now(), doneAt: null, comments: [],
  };
  if (t.start && t.due && t.start > t.due) [t.start, t.due] = [t.due, t.start];
  if (isDoneCol(plan, t.col)) t.doneAt = Date.now();
  return t;
}
export const firstOpenCol = (plan) => plan.cols.find((c) => !c.done) || plan.cols[0];
export const firstDoneCol = (plan) => plan.cols.find((c) => c.done) || null;
export const colById = (plan, id) => plan.cols.find((c) => c.id === id) || null;
export const isDoneCol = (plan, id) => !!colById(plan, id)?.done;
export const isDone = (plan, t) => isDoneCol(plan, t.col);
export const taskById = (plan, id) => plan.tasks.find((t) => t.id === id) || null;
export const personById = (plan, id) => plan.people.find((p) => p.id === id) || null;
export const labelById = (plan, id) => plan.labels.find((l) => l.id === id) || null;
export const nextOrder = (plan, col) => Math.max(0, ...plan.tasks.filter((t) => t.col === col).map((t) => t.order || 0)) + 1;
export const tasksIn = (plan, col) => plan.tasks.filter((t) => t.col === col).sort((a, b) => a.order - b.order);
export const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
export function nextColor(list, palette = PALETTE) { const used = new Set(list.map((x) => x.color)); return palette.find((c) => !used.has(c)) || palette[list.length % palette.length]; }
/** Finds a person by name (or the start of one), or adds them. */
export function personNamed(plan, name, create = true) {
  const n = name.trim().replace(/^@/, ''); if (!n) return null; const low = n.toLowerCase();
  const hit = plan.people.find((p) => p.name.toLowerCase() === low) || plan.people.find((p) => p.name.toLowerCase().split(/\s+/)[0] === low) || plan.people.find((p) => p.name.toLowerCase().startsWith(low));
  if (hit || !create) return hit || null;
  const p = { id: uid('ps'), name: n[0].toUpperCase() + n.slice(1), color: nextColor(plan.people) }; plan.people.push(p); return p;
}
export function labelNamed(plan, name, create = true) {
  const n = name.trim().replace(/^#/, ''); if (!n) return null; const low = n.toLowerCase();
  const hit = plan.labels.find((l) => l.name.toLowerCase() === low) || plan.labels.find((l) => l.name.toLowerCase().startsWith(low));
  if (hit || !create) return hit || null;
  const l = { id: uid('lb'), name: n, color: nextColor(plan.labels) }; plan.labels.push(l); return l;
}
/** Marks a task done or not done by moving it to the first done (or open) column. Repeating tasks come back with the next date. */
export function setDone(plan, t, done, now = today()) {
  if (done === isDone(plan, t)) return { changed: false };
  if (done) {
    if (t.repeat && (t.due || t.start)) {
      const next = nextRepeat(t, now); const len = t.start && t.due ? diffDays(t.start, t.due) : 0;
      if (t.due) { t.due = next; if (t.start) t.start = addDays(next, -len); } else t.start = next;
      for (const c of t.checklist) c.done = false;
      t.doneCount = (t.doneCount || 0) + 1; t.lastDone = now; t.updated = Date.now();
      return { changed: true, repeated: next };
    }
    const dc = firstDoneCol(plan); if (!dc) return { changed: false };
    t.prevCol = t.col; t.col = dc.id; t.order = nextOrder(plan, dc.id); t.doneAt = Date.now();
  } else {
    const back = t.prevCol && colById(plan, t.prevCol) && !isDoneCol(plan, t.prevCol) ? t.prevCol : firstOpenCol(plan).id;
    t.col = back; t.order = nextOrder(plan, back); t.doneAt = null;
  }
  t.updated = Date.now(); return { changed: true };
}
/** Moves a task to a column (at a position), keeping doneAt right. */
export function moveTo(plan, t, colId, index = null) {
  const wasDone = isDone(plan, t); const list = tasksIn(plan, colId).filter((x) => x.id !== t.id);
  if (colId !== t.col) t.prevCol = t.col;
  t.col = colId; list.splice(index == null ? list.length : Math.max(0, Math.min(index, list.length)), 0, t);
  list.forEach((x, i) => { x.order = i + 1; });
  const nowDone = isDoneCol(plan, colId);
  if (nowDone && !wasDone) t.doneAt = Date.now(); else if (!nowDone) t.doneAt = null;
  t.updated = Date.now();
}
export function deleteTasks(plan, ids) {
  const gone = new Set(ids); plan.tasks = plan.tasks.filter((t) => !gone.has(t.id));
  for (const t of plan.tasks) if (t.deps.some((d) => gone.has(d))) t.deps = t.deps.filter((d) => !gone.has(d));
}
export function duplicateTask(plan, t) { const c = JSON.parse(JSON.stringify(t)); c.id = uid('tk'); c.title = t.title + ' (copy)'; c.created = c.updated = Date.now(); c.order = t.order + 0.5; c.comments = []; plan.tasks.push(c); tasksIn(plan, c.col).forEach((x, i) => { x.order = i + 1; }); return c; }
export function deleteCol(plan, colId, moveTo = null) {
  const i = plan.cols.findIndex((c) => c.id === colId); if (i < 0 || plan.cols.length <= 1) return false;
  const target = moveTo && moveTo !== colId ? moveTo : null;
  if (target) for (const t of tasksIn(plan, colId)) { t.col = target; t.order = nextOrder(plan, target); }
  else deleteTasks(plan, plan.tasks.filter((t) => t.col === colId).map((t) => t.id));
  plan.cols.splice(i, 1); return true;
}
export const progressOf = (t) => (t.checklist.length ? t.checklist.filter((c) => c.done).length / t.checklist.length : null);
/** Tasks this one waits for that aren't done yet. */
export const blockers = (plan, t) => t.deps.map((id) => taskById(plan, id)).filter((d) => d && !isDone(plan, d));
export const dependents = (plan, t) => plan.tasks.filter((x) => x.deps.includes(t.id));
/** Would making `to` wait for `from` create a loop? */
export function wouldLoop(plan, from, to) {
  if (from === to) return true; const seen = new Set(); const stack = [from];
  while (stack.length) { const id = stack.pop(); if (id === to) return true; if (seen.has(id)) continue; seen.add(id); const t = taskById(plan, id); if (t) stack.push(...t.deps); }
  return false;
}
export function addDep(plan, from, to) { const t = taskById(plan, to); if (!t || !taskById(plan, from) || t.deps.includes(from) || wouldLoop(plan, from, to)) return false; t.deps.push(from); t.updated = Date.now(); return true; }

/* ---------------- Scheduling ---------------- */
/** First and last day a task covers on a timeline (or null when it has no dates). */
export function spanOf(t) { if (!t.start && !t.due) return null; const a = t.start || t.due, b = t.due || t.start; return a <= b ? [a, b] : [b, a]; }
/** Shifts a task's dates by `days`. With `linked`, tasks that wait for it move later if they would now start too early. */
export function shiftTask(plan, t, days, { linked = true } = {}) {
  if (!days) return [];
  if (t.start) t.start = addDays(t.start, days); if (t.due) t.due = addDays(t.due, days); t.updated = Date.now();
  return linked ? pushDependents(plan, t) : [];
}
/** Moves tasks that wait for `t` (and theirs, and so on) so each starts the day after what it waits for ends. */
export function pushDependents(plan, t) {
  const moved = []; const queue = [t]; let guard = 0;
  while (queue.length && guard++ < 5000) {
    const cur = queue.shift(); const end = spanOf(cur)?.[1]; if (!end) continue;
    for (const d of dependents(plan, cur)) {
      const sp = spanOf(d); if (!sp || isDone(plan, d)) continue;
      const need = addDays(end, cur.milestone ? 0 : 1); if (sp[0] >= need) continue;
      const by = diffDays(sp[0], need); if (d.start) d.start = addDays(d.start, by); if (d.due) d.due = addDays(d.due, by); d.updated = Date.now(); moved.push(d); queue.push(d);
    }
  }
  return moved;
}
/** Gives dates to tasks without them, in order: each starts after what it waits for, and each person (or "no one")
 *  does one task at a time, so tasks line up one after another instead of all landing on the same day. */
export function autoSchedule(plan, ids, now = today(), days = () => 1) {
  const want = new Set(ids); const seen = new Set(); const out = []; const free = new Map(); // person -> first free day
  for (const t of plan.tasks) { const sp = spanOf(t); if (!sp || isDone(plan, t) || sp[1] < now) continue; const k = t.who || ''; const nx = addDays(sp[1], 1); if (!free.has(k) || free.get(k) < nx) free.set(k, nx); }
  const visit = (t, depth = 0) => {
    if (seen.has(t.id) || depth > 200) return; seen.add(t.id);
    for (const d of t.deps) { const x = taskById(plan, d); if (x) visit(x, depth + 1); }
    if (!want.has(t.id) || spanOf(t) || isDone(plan, t)) return;
    const after = t.deps.map((d) => spanOf(taskById(plan, d) || {})?.[1]).filter(Boolean).sort().pop();
    const k = t.who || ''; const start = maxD(now, after ? addDays(after, 1) : now, free.get(k) || now); const len = Math.max(1, days(t));
    t.start = len > 1 ? start : null; t.due = addDays(start, len - 1); t.updated = Date.now(); free.set(k, addDays(t.due, 1)); out.push(t);
  };
  const order = ids.map((id) => taskById(plan, id)).filter(Boolean).sort((a, b) => b.priority - a.priority || plan.cols.findIndex((c) => c.id === b.col) - plan.cols.findIndex((c) => c.id === a.col) || a.created - b.created);
  for (const t of order) visit(t);
  return out;
}
/** The chain of tasks that decides when the plan finishes (the critical path): the task(s) that end last, then
 *  whatever each of them waits for that ends latest, and so on back to the start. */
export function criticalSet(plan) {
  const live = (t) => t && spanOf(t) && !isDone(plan, t);
  const ts = plan.tasks.filter(live); if (!ts.length) return new Set();
  const end = ts.map((t) => spanOf(t)[1]).sort().pop(); const out = new Set(); const queue = ts.filter((t) => spanOf(t)[1] === end);
  while (queue.length) {
    const t = queue.shift(); if (out.has(t.id)) continue; out.add(t.id);
    const pre = t.deps.map((id) => taskById(plan, id)).filter(live); if (!pre.length) continue;
    const last = pre.map((d) => spanOf(d)[1]).sort().pop(); queue.push(...pre.filter((d) => spanOf(d)[1] === last));
  }
  return out;
}
/** Problems worth knowing about: overdue work, tasks starting before what they wait for ends, too much in one column. */
export function problems(plan, now = today()) {
  const out = [];
  for (const t of plan.tasks) {
    if (isDone(plan, t)) continue;
    if (t.due && t.due < now) out.push({ kind: 'overdue', task: t.id, text: `“${t.title}” was due ${niceDate(t.due, now)}.` });
    const sp = spanOf(t);
    for (const d of t.deps.map((id) => taskById(plan, id)).filter(Boolean)) {
      const ds = spanOf(d); if (sp && ds && !isDone(plan, d) && sp[0] <= ds[1] && !d.milestone) out.push({ kind: 'order', task: t.id, text: `“${t.title}” starts ${niceDate(sp[0], now)}, before “${d.title}” is finished (${niceDate(ds[1], now)}).` });
    }
  }
  for (const c of plan.cols) { const n = plan.tasks.filter((t) => t.col === c.id).length; if (c.wip && n > c.wip) out.push({ kind: 'wip', col: c.id, text: `“${c.name}” has ${n} tasks (the limit is ${c.wip}).` }); }
  const load = new Map(); // person -> day -> count
  for (const t of plan.tasks) { if (!t.who || isDone(plan, t)) continue; const sp = spanOf(t); if (!sp || diffDays(sp[0], sp[1]) > 30) continue; for (let d = sp[0]; d <= sp[1]; d = addDays(d, 1)) { const k = t.who + '|' + d; load.set(k, (load.get(k) || 0) + 1); } }
  const busy = new Map(); for (const [k, n] of load) if (n >= 4) { const [who, d] = k.split('|'); if (d >= now) { const a = busy.get(who) || []; a.push(d); busy.set(who, a); } }
  for (const [who, days] of busy) out.push({ kind: 'load', who, text: `${personById(plan, who)?.name || 'Someone'} has 4 or more tasks on ${days.length === 1 ? niceDate(days[0], now) : `${days.length} days (from ${niceDate(days.sort()[0], now)})`}.` });
  return out;
}

/* ---------------- Repeating tasks ---------------- */
const UNITS = { day: 'day', days: 'day', week: 'week', weeks: 'week', month: 'month', months: 'month', year: 'year', years: 'year' };
export function repeatText(r) {
  if (!r) return ''; if (r.weekdays) return 'Every weekday';
  const unit = r.unit + (r.every > 1 ? 's' : ''); let s = r.every > 1 ? `Every ${r.every} ${unit}` : ({ day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' })[r.unit];
  if (r.unit === 'week' && r.day != null && r.every === 1) s = `Every ${dayName(r.day)}`;
  return s;
}
/** The next date for a repeating task after `now` (it skips dates already past). */
export function nextRepeat(t, now = today()) {
  const r = t.repeat; let d = t.due || t.start || now; let guard = 0;
  const step = (x) => {
    if (r.weekdays) { let y = addDays(x, 1); while ([0, 6].includes(dow(y))) y = addDays(y, 1); return y; }
    if (r.unit === 'day') return addDays(x, r.every); if (r.unit === 'week') return addDays(x, 7 * r.every);
    if (r.unit === 'month') return addMonths(x, r.every); return addMonths(x, 12 * r.every);
  };
  do { d = step(d); } while (d <= now && guard++ < 2000);
  return d;
}

/* ---------------- Quick add ("Call the venue fri !high @sam #event") ---------------- */
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const MON_RX = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DAY_RX = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const monIdx = (s) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(s.slice(0, 3).toLowerCase());
const dayIdx = (s) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(s.slice(0, 3).toLowerCase());
const DATE_RX = [
  'day after tomorrow', 'today', 'tonight', 'tomorrow', 'tmrw?', 'yesterday',
  `(?:this |next )?(?:${DAY_RX})`, 'next week', 'this week', 'end of (?:the )?week', '(?:this |next )?weekend', 'end of (?:the )?month', 'next month', 'end of (?:the )?year',
  `in (?:\\d+|${Object.keys(NUMW).join('|')}) (?:days?|weeks?|months?|years?)`,
  '\\d{4}-\\d{1,2}-\\d{1,2}', '\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?',
  `(?:${MON_RX})\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?`, `\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MON_RX})(?:,? \\d{4})?`,
].join('|');
/** Turns a date phrase ("fri", "next week", "dec 30", "in 3 days") into 'YYYY-MM-DD', relative to `now`. */
export function parseDatePhrase(phrase, now = today(), ws = 1, mFirst = true) {
  const s = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  if (s === 'today' || s === 'tonight') return now; if (/^tmrw?$|^tomorrow$/.test(s)) return addDays(now, 1);
  if (s === 'day after tomorrow') return addDays(now, 2); if (s === 'yesterday') return addDays(now, -1);
  let m;
  if ((m = s.match(new RegExp(`^(this |next )?(${DAY_RX})$`)))) {
    const want = dayIdx(m[2]); let d = addDays(now, (want - dow(now) + 7) % 7);
    if (m[1] === 'next ' && d < addDays(startOfWeek(now, ws), 7)) d = addDays(d, 7);
    return d;
  }
  if (s === 'next week') return addDays(startOfWeek(now, ws), 7); if (s === 'this week') return now;
  if (/^end of (the )?week$/.test(s)) { const fri = addDays(startOfWeek(now, 1), 4); return fri < now ? now : fri; }
  if ((m = s.match(/^(this |next )?weekend$/))) { let d = dow(now) === 0 ? now : addDays(now, (6 - dow(now) + 7) % 7); if (m[1] === 'next ') d = addDays(d, 7); return d; }
  if (/^end of (the )?month$/.test(s)) return endOfMonth(now); if (s === 'next month') return startOfMonth(addMonths(startOfMonth(now), 1));
  if (/^end of (the )?year$/.test(s)) return now.slice(0, 4) + '-12-31';
  if ((m = s.match(/^in (\w+) (day|days|week|weeks|month|months|year|years)$/))) {
    const n = /^\d+$/.test(m[1]) ? +m[1] : NUMW[m[1]]; if (!n) return null; const u = UNITS[m[2]];
    return u === 'day' ? addDays(now, n) : u === 'week' ? addDays(now, 7 * n) : u === 'month' ? addMonths(now, n) : addMonths(now, 12 * n);
  }
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return valid(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/))) {
    let [a, b] = [+m[1], +m[2]]; if (!mFirst) [a, b] = [b, a]; if (a > 12 && b <= 12) [a, b] = [b, a];
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null; return y ? valid(y, a, b) : upcoming(now, a, b);
  }
  if ((m = s.match(new RegExp(`^(${MON_RX})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`)))) return m[3] ? valid(+m[3], monIdx(m[1]) + 1, +m[2]) : upcoming(now, monIdx(m[1]) + 1, +m[2]);
  if ((m = s.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MON_RX})(?:,? (\\d{4}))?$`)))) return m[3] ? valid(+m[3], monIdx(m[2]) + 1, +m[1]) : upcoming(now, monIdx(m[2]) + 1, +m[1]);
  return null;
}
function valid(y, mo, d) { if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo - 1)) return null; return `${y}-${pad(mo)}-${pad(d)}`; }
/** Month/day without a year: this year, or next year when that day has already passed (by more than a week). */
function upcoming(now, mo, d) { const y = +now.slice(0, 4); const a = valid(y, mo, d); if (!a) return valid(y + 1, mo, d); return diffDays(now, a) < -7 ? valid(y + 1, mo, d) : a; }

/**
 * Reads a one-line task: "Book the venue fri !high @sam #event every week".
 * Returns {title, due, start, time, priority, who, labels, repeat, found: [{kind, text, label}]}. skip: kinds not to read.
 */
export function parseQuick(text, { now = today(), ws = 1, mFirst = true, skip = [] } = {}) {
  let s = ' ' + text + ' '; const found = []; const out = { priority: 0, who: null, labels: [], due: null, start: null, time: null, repeat: null };
  const take = (rx, kind, fn) => { if (skip.includes(kind)) return; s = s.replace(rx, (...m) => { const r = fn(...m); if (r === false) return m[0]; found.push({ kind, text: m[0].trim(), label: r }); return ' '; }); };
  // Repeats ("every monday", "daily", "every 2 weeks", "weekdays")
  take(new RegExp(`\\s(?:every (?:(\\d+|other) )?(day|days|week|weeks|month|months|year|years|${DAY_RX})|(daily|weekly|monthly|yearly|annually)|every weekday|weekdays)(?=[\\s,.!?]|$)`, 'i'), 'repeat', (m0, n, unit, word) => {
    if (/weekday/i.test(m0)) out.repeat = { every: 1, unit: 'day', weekdays: true };
    else if (word) out.repeat = { every: 1, unit: ({ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' })[word.toLowerCase()] };
    else if (dayIdx(unit) >= 0 && !UNITS[unit.toLowerCase()]) { out.repeat = { every: 1, unit: 'week', day: dayIdx(unit) }; if (!out.due) out.due = parseDatePhrase(unit, now, ws, mFirst); }
    else out.repeat = { every: n === 'other' ? 2 : +(n || 1), unit: UNITS[unit.toLowerCase()] };
    return repeatText(out.repeat);
  });
  // Priority: !urgent !high !medium !low, !1-!4, or ! to !!!!
  take(/\s!(urgent|high|medium|med|low|[1-4])(?=[\s,.?]|$)/i, 'priority', (m0, w) => { out.priority = /^\d$/.test(w) ? +w : ({ urgent: 4, high: 3, medium: 2, med: 2, low: 1 })[w.toLowerCase()]; return PRIORITIES[out.priority].name; });
  if (!out.priority) take(/\s(!{1,4})(?=\s|$)/, 'priority', (m0, b) => { out.priority = b.length; return PRIORITIES[out.priority].name; });
  take(/\s@([\p{L}\p{N}_.'-]+)/u, 'who', (m0, n) => { out.who = n.replace(/[.,]$/, ''); return out.who; });
  take(/\s#([\p{L}\p{N}_-]+)/gu, 'label', (m0, n) => { out.labels.push(n); return '#' + n; });
  take(/\s(?:at )?(\d{1,2})(?::(\d{2}))? ?(am|pm)(?=[\s,.]|$)|\sat (\d{1,2}):(\d{2})(?=[\s,.]|$)/i, 'time', (m0, h1, m1, ap, h2, m2) => {
    let hh = +(h1 ?? h2), mm = +(m1 ?? m2 ?? 0); if (ap) { if (hh > 12) return false; hh = (hh % 12) + (/pm/i.test(ap) ? 12 : 0); } if (hh > 23 || mm > 59) return false;
    out.time = `${pad(hh)}:${pad(mm)}`; return niceTime(out.time);
  });
  take(new RegExp(`\\sfrom (${DATE_RX}) (?:to|until|till|-) (${DATE_RX})(?=[\\s,.!?]|$)`, 'i'), 'dates', (m0, a, b) => {
    const da = parseDatePhrase(a, now, ws, mFirst), db = parseDatePhrase(b, now, ws, mFirst); if (!da || !db) return false;
    [out.start, out.due] = da <= db ? [da, db] : [db, da]; return `${niceDate(out.start, now)} – ${niceDate(out.due, now)}`;
  });
  take(new RegExp(`\\s(?:starts?|starting|begin(?:s|ning)?) (?:on )?(${DATE_RX})(?=[\\s,.!?]|$)`, 'i'), 'start', (m0, a) => { const d = parseDatePhrase(a, now, ws, mFirst); if (!d) return false; out.start = d; return 'Starts ' + niceDate(d, now); });
  if (!out.due || out.repeat?.day != null) take(new RegExp(`\\s(?:(?:due|by|on|before|until) )?(${DATE_RX})(?=[\\s,.!?]|$)`, 'i'), 'due', (m0, a) => { const d = parseDatePhrase(a, now, ws, mFirst); if (!d) return false; out.due = d; return 'Due ' + niceDate(d, now); });
  if (out.repeat && out.due && !found.some((f) => f.kind === 'due')) found.push({ kind: 'due', text: '', label: 'Due ' + niceDate(out.due, now) });
  if (out.start && out.due && out.start > out.due) out.start = null;
  const title = s.replace(/\s+/g, ' ').replace(/\s([,.!?])/g, '$1').trim().replace(/^[,.\-–:]+\s*|\s*[,\-–:]+$/g, '');
  return { title: title || text.trim(), ...out, found };
}

/* ---------------- Filtering and sorting ---------------- */
export function matches(plan, t, f = plan.filter, now = today(), ws = 1) {
  if (!f) return true;
  if (f.hideDone && isDone(plan, t)) return false;
  if (f.who && (f.who === 'none' ? t.who : t.who !== f.who)) return false;
  if (f.label && !t.labels.includes(f.label)) return false;
  if (f.priority && t.priority < f.priority) return false;
  if (f.due) {
    const d = t.due; const wk = addDays(startOfWeek(now, ws), 6);
    if (f.due === 'overdue' && !(d && d < now && !isDone(plan, t))) return false;
    if (f.due === 'today' && d !== now) return false;
    if (f.due === 'week' && !(d && d >= now && d <= wk)) return false;
    if (f.due === 'none' && d) return false;
  }
  if (f.q) {
    const q = f.q.toLowerCase(); const hay = [t.title, t.notes, ...t.labels.map((id) => labelById(plan, id)?.name || ''), personById(plan, t.who)?.name || '', ...t.checklist.map((c) => c.text)].join(' ').toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}
export const filterActive = (f) => !!(f && (f.q || f.who || f.label || f.priority || f.due || f.hideDone));
const SORTERS = {
  order: (a, b) => a.order - b.order, title: (a, b) => a.title.localeCompare(b.title), priority: (a, b) => b.priority - a.priority,
  due: (a, b) => (a.due || '9999') .localeCompare(b.due || '9999'), start: (a, b) => (spanOf(a)?.[0] || '9999').localeCompare(spanOf(b)?.[0] || '9999'),
  created: (a, b) => a.created - b.created, updated: (a, b) => b.updated - a.updated,
};
export function sortTasks(list, key = 'order', dir = 1, plan = null) {
  const by = key === 'who' && plan ? (a, b) => (personById(plan, a.who)?.name || '~').localeCompare(personById(plan, b.who)?.name || '~') : key === 'col' && plan ? (a, b) => plan.cols.findIndex((c) => c.id === a.col) - plan.cols.findIndex((c) => c.id === b.col) : SORTERS[key] || SORTERS.order;
  return [...list].sort((a, b) => by(a, b) * dir || a.order - b.order);
}
/** Groups for swimlanes and list sections: [{key, name, color, tasks, set(task)}]. */
export function groupsOf(plan, tasks, by) {
  if (by === 'who') return [...plan.people.map((p) => ({ key: p.id, name: p.name, color: p.color, test: (t) => t.who === p.id, set: (t) => { t.who = p.id; } })), { key: 'none', name: 'No one', color: '#8a94a6', test: (t) => !t.who, set: (t) => { t.who = null; } }].map((g) => ({ ...g, tasks: tasks.filter(g.test) }));
  if (by === 'priority') return [...PRIORITIES].reverse().map((p) => ({ key: 'p' + p.v, name: p.name, color: p.color, tasks: tasks.filter((t) => t.priority === p.v), set: (t) => { t.priority = p.v; } }));
  if (by === 'label') return [...plan.labels.map((l) => ({ key: l.id, name: l.name, color: l.color, tasks: tasks.filter((t) => t.labels[0] === l.id), set: (t) => { t.labels = [l.id, ...t.labels.filter((x) => x !== l.id)]; } })), { key: 'none', name: 'No label', color: '#8a94a6', tasks: tasks.filter((t) => !t.labels.length || !labelById(plan, t.labels[0])), set: (t) => { t.labels = []; } }];
  if (by === 'col') return plan.cols.map((c) => ({ key: c.id, name: c.name, color: c.color, col: c, tasks: tasks.filter((t) => t.col === c.id) }));
  return [{ key: 'all', name: '', color: null, tasks, set: () => {} }];
}

/* ---------------- Numbers ---------------- */
export function stats(plan, now = today(), ws = 1) {
  const open = plan.tasks.filter((t) => !isDone(plan, t)); const wkEnd = addDays(startOfWeek(now, ws), 6); const wkStart = startOfWeek(now, ws);
  const doneWeek = plan.tasks.filter((t) => isDone(plan, t) && t.doneAt && fmtD(new Date(t.doneAt)) >= wkStart);
  return {
    total: plan.tasks.length, done: plan.tasks.length - open.length, open: open.length, pct: plan.tasks.length ? Math.round((plan.tasks.length - open.length) / plan.tasks.length * 100) : 0,
    overdue: open.filter((t) => t.due && t.due < now).length, today: open.filter((t) => t.due === now).length, week: open.filter((t) => t.due && t.due >= now && t.due <= wkEnd).length,
    doneThisWeek: doneWeek.length, blocked: open.filter((t) => blockers(plan, t).length).length,
    byCol: plan.cols.map((c) => ({ id: c.id, name: c.name, n: plan.tasks.filter((t) => t.col === c.id).length })),
    end: plan.tasks.map((t) => spanOf(t)?.[1]).filter(Boolean).sort().pop() || null,
  };
}
/** What to work on next: overdue and due-soon first, then by priority; tasks still waiting on others come last. */
export function upNext(plan, now = today(), n = 5, who = null) {
  const open = plan.tasks.filter((t) => !isDone(plan, t) && (!who || t.who === who));
  const score = (t) => {
    let s = t.priority * 10; if (t.due) { const d = diffDays(now, t.due); s += d < 0 ? 60 - d : d === 0 ? 50 : d <= 2 ? 35 : d <= 7 ? 20 : 0; }
    const ci = plan.cols.findIndex((c) => c.id === t.col); if (ci > 0) s += 8; // already started
    s += Math.min(3, dependents(plan, t).filter((d) => !isDone(plan, d)).length) * 6; // other tasks wait for it
    if (t.start && t.start > now) s -= 30; if (blockers(plan, t).length) s -= 100; return s;
  };
  return open.map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.t);
}

/* ---------------- Text out: reports, CSV, calendar files ---------------- */
export function reportMarkdown(plan, now = today(), ws = 1) {
  const S = stats(plan, now, ws); const who = (t) => (t.who ? ` (${personById(plan, t.who)?.name})` : ''); const line = (t) => `- ${t.title}${who(t)}${t.due ? ` · due ${niceDate(t.due, now)}` : ''}`;
  const wkStart = startOfWeek(now, ws); const open = plan.tasks.filter((t) => !isDone(plan, t));
  const sec = (title, list) => (list.length ? `\n## ${title}\n\n${list.map(line).join('\n')}\n` : '');
  const doneWeek = plan.tasks.filter((t) => isDone(plan, t) && t.doneAt && fmtD(new Date(t.doneAt)) >= wkStart);
  const doing = open.filter((t) => plan.cols.findIndex((c) => c.id === t.col) > 0 || (t.start && t.start <= now));
  const overdue = open.filter((t) => t.due && t.due < now); const soon = open.filter((t) => t.due && t.due >= now && t.due <= addDays(now, 7) && !overdue.includes(t));
  const blocked = open.filter((t) => blockers(plan, t).length);
  return `# ${plan.name}: status update\n\n${longDate(now)}. ${S.done} of ${S.total} tasks done (${S.pct}%).${S.overdue ? ` ${S.overdue} overdue.` : ''}${S.end ? ` Planned to finish ${niceDate(S.end, now)}.` : ''}\n`
    + sec('Done this week', doneWeek) + sec('In progress', doing.filter((t) => !overdue.includes(t)).slice(0, 15)) + sec('Overdue', overdue) + sec('Due in the next 7 days', soon) + sec('Waiting on other tasks', blocked.slice(0, 10));
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"' : s; };
export function toCSV(plan, tasks = plan.tasks) {
  const head = ['Title', 'Status', 'Assignee', 'Priority', 'Labels', 'Start', 'Due', 'Done', 'Checklist', 'Notes'];
  const rows = sortTasks(tasks, 'col', 1, plan).map((t) => [t.title, colById(plan, t.col)?.name, personById(plan, t.who)?.name || '', t.priority ? PRIORITIES[t.priority].name : '', t.labels.map((id) => labelById(plan, id)?.name).filter(Boolean).join(', '), t.start || '', t.due || '', isDone(plan, t) ? 'Yes' : 'No', t.checklist.map((c) => (c.done ? '[x] ' : '[ ] ') + c.text).join('; '), t.notes]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}
export function tableRows(plan, tasks = plan.tasks) {
  return [['Task', 'Status', 'Assignee', 'Priority', 'Start', 'Due', 'Done'], ...sortTasks(tasks, 'col', 1, plan).map((t) => [t.title, colById(plan, t.col)?.name || '', personById(plan, t.who)?.name || '', t.priority ? PRIORITIES[t.priority].name : '', t.start || '', t.due || '', isDone(plan, t) ? 'Yes' : 'No'])];
}
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',' || c === '\t' && !text.includes(',')) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
/** Adds tasks from table rows (the first row names the columns). Returns how many were added. */
export function importRows(plan, rows, now = today()) {
  if (!rows.length) return 0;
  const head = rows[0].map((x) => String(x).trim().toLowerCase()); const col = (...names) => head.findIndex((x) => names.some((n) => x === n || x.startsWith(n)));
  const ci = { title: col('title', 'task', 'name', 'summary', 'subject', 'item'), status: col('status', 'column', 'state', 'list', 'stage', 'section'), who: col('assignee', 'assigned', 'owner', 'who', 'person', 'responsible'), pri: col('priority', 'importance'), labels: col('labels', 'label', 'tags', 'tag', 'category'), start: col('start', 'begin'), due: col('due', 'deadline', 'end', 'finish', 'date'), done: col('done', 'complete', 'completed'), notes: col('notes', 'description', 'details', 'comment'), check: col('checklist', 'subtasks') };
  const hasHead = ci.title >= 0; const body = hasHead ? rows.slice(1) : rows; if (!hasHead) ci.title = 0;
  const date = (v) => { const s = String(v || '').trim(); if (!s) return null; return parseDatePhrase(s, now, 1, true) || (isDate(s.slice(0, 10)) ? s.slice(0, 10) : null); };
  let n = 0;
  for (const r of body) {
    const title = String(r[ci.title] ?? '').trim(); if (!title) continue;
    let colId = null; const st = ci.status >= 0 ? String(r[ci.status] || '').trim() : '';
    if (st) { let c = plan.cols.find((x) => x.name.toLowerCase() === st.toLowerCase()); if (!c) { c = newCol(st, COL_COLORS[plan.cols.length % COL_COLORS.length], /^(done|complete|completed|finished|closed)$/i.test(st)); const di = plan.cols.findIndex((x) => x.done); plan.cols.splice(di >= 0 && !c.done ? di : plan.cols.length, 0, c); } colId = c.id; }
    if (ci.done >= 0 && /^(yes|y|true|1|x|done|✓)$/i.test(String(r[ci.done] || '').trim())) colId = firstDoneCol(plan)?.id || colId;
    const pv = ci.pri >= 0 ? String(r[ci.pri] || '').trim().toLowerCase() : ''; const priority = PRIORITIES.findIndex((p) => p.name.toLowerCase() === pv || p.short.toLowerCase() === pv);
    const t = newTask(plan, {
      title, col: colId, who: ci.who >= 0 && String(r[ci.who] || '').trim() ? personNamed(plan, String(r[ci.who]))?.id : null, priority: priority > 0 ? priority : /^[1-4]$/.test(pv) ? +pv : 0,
      labels: ci.labels >= 0 ? String(r[ci.labels] || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((x) => labelNamed(plan, x).id) : [],
      start: ci.start >= 0 ? date(r[ci.start]) : null, due: ci.due >= 0 ? date(r[ci.due]) : null, notes: ci.notes >= 0 ? String(r[ci.notes] || '') : '',
      checklist: ci.check >= 0 ? String(r[ci.check] || '').split(';').map((x) => x.trim()).filter(Boolean).map((x) => ({ id: uid('ck'), text: x.replace(/^\[[ xX]\]\s*/, ''), done: /^\[[xX]\]/.test(x) })) : [],
    });
    plan.tasks.push(t); n++;
  }
  return n;
}
const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };
/** A calendar file (.ics) with every dated task, for Google Calendar, Outlook, Apple Calendar and others. */
export function toICS(plan, tasks = plan.tasks) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = tasks.filter((t) => spanOf(t)).map((t) => {
    const [a, b] = spanOf(t); const lines = ['BEGIN:VEVENT', `UID:${t.id}@enterprise-plan`, `DTSTAMP:${stamp}`];
    if (t.time && !t.start) { const dt = t.due.replace(/-/g, '') + 'T' + t.time.replace(':', '') + '00'; lines.push(`DTSTART:${dt}`, 'DURATION:PT1H'); }
    else lines.push(`DTSTART;VALUE=DATE:${a.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(b, 1).replace(/-/g, '')}`);
    lines.push(`SUMMARY:${icsText((isDone(plan, t) ? '✓ ' : '') + t.title)}`);
    const desc = [t.notes, t.checklist.length ? t.checklist.map((c) => (c.done ? '☑ ' : '☐ ') + c.text).join('\n') : '', `Plan: ${plan.name} · ${colById(plan, t.col)?.name || ''}`].filter(Boolean).join('\n\n');
    lines.push(`DESCRIPTION:${icsText(desc)}`);
    if (t.repeat) { const r = t.repeat; lines.push('RRULE:' + (r.weekdays ? 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' : `FREQ=${({ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' })[r.unit]};INTERVAL=${r.every}`)); }
    lines.push('END:VEVENT'); return lines.map(fold).join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Enterprise//Enterprise Plan//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(plan.name)}`, ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
/** Events from a calendar file (.ics) as tasks: [{title, start, due, time, notes}]. */
export function icsToTasks(text) {
  const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/); const out = []; let ev = null;
  const un = (v) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const day = (v) => { const m = String(v).match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/); return m ? { d: `${m[1]}-${m[2]}-${m[3]}`, t: m[4] ? `${m[4]}:${m[5]}` : null, allDay: !m[4] } : null; };
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT' || line === 'BEGIN:VTODO') { ev = {}; continue; }
    if ((line === 'END:VEVENT' || line === 'END:VTODO') && ev) {
      if (ev.title) { const a = ev.start, b = ev.end; let due = b?.d || a?.d || null; if (b?.allDay && a && b.d > a.d) due = addDays(b.d, -1); out.push({ title: ev.title, start: a && due && a.d < due ? a.d : null, due: due || a?.d || null, time: a?.t || null, notes: ev.notes || '' }); }
      ev = null; continue;
    }
    if (!ev) continue; const k = line.slice(0, line.indexOf(':')).split(';')[0].toUpperCase(); const v = line.slice(line.indexOf(':') + 1);
    if (k === 'SUMMARY') ev.title = un(v).trim(); else if (k === 'DESCRIPTION') ev.notes = un(v); else if (k === 'DTSTART') ev.start = day(v); else if (k === 'DTEND' || k === 'DUE') ev.end = day(v);
  }
  return out.slice(0, 1000);
}
/** Tasks from plain text: one per line (bullets, numbers and checkboxes are fine; "[x]" lines are done). */
export function linesToTasks(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^#{1,6}\s/.test(l)).map((l) => {
    const done = /^[-*•]?\s*\[[xX✓]\]/.test(l); return { title: l.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/^\[[ xX✓]\]\s*/, '').trim(), done };
  }).filter((x) => x.title.length > 1).slice(0, 300);
}

/* ---------------- Templates ---------------- */
// Columns: [name, color, done]. Tasks: t title, c column, p priority, l labels, s/d start/due in days from today,
// dep indexes of tasks it waits for, m milestone, ck checklist, n notes, w person index.
export const TEMPLATES = [
  { id: 'blank', name: 'Blank board', icon: 'kanban', color: '#8a94a6', desc: 'Three columns to start from: To do, Doing and Done.', view: 'board', cols: [['To do'], ['Doing', '#4f86ff'], ['Done', '#34c38f', true]], tasks: [] },
  {
    id: 'week', name: 'My week', icon: 'list-checks', color: '#4f86ff', desc: 'A personal to-do board for the week ahead, with a few examples.', view: 'board',
    cols: [['Later', '#8a94a6'], ['This week', '#4f86ff'], ['Today', '#f7b93e'], ['Done', '#34c38f', true]], labels: [['Home', '#34c38f'], ['Work', '#4f86ff'], ['Errands', '#ff7a45']],
    tasks: [{ t: 'Plan meals for the week', c: 1, l: [0], d: 1 }, { t: 'Reply to important emails', c: 2, l: [1], p: 3, d: 0 }, { t: 'Pick up a package', c: 2, l: [2], d: 0 }, { t: 'Book a dentist appointment', c: 0, l: [0], p: 1 }, { t: 'Water the plants', c: 1, l: [0], d: 3, repeat: { every: 3, unit: 'day' } }, { t: 'Weekly review: what went well?', c: 1, d: 4, repeat: { every: 1, unit: 'week' }, ck: ['Clear the inbox', 'Check next week’s calendar', 'Pick 3 goals for next week'] }],
  },
  {
    id: 'project', name: 'Project plan', icon: 'chart-gantt', color: '#9b6bff', desc: 'Phases on a timeline with milestones and linked tasks. Change the dates and everything after moves with them.', view: 'timeline',
    cols: [['Not started', '#8a94a6'], ['In progress', '#4f86ff'], ['Review', '#9b6bff'], ['Done', '#34c38f', true]], labels: [['Planning', '#9b6bff'], ['Build', '#4f86ff'], ['Launch', '#ff7a45']],
    tasks: [
      { t: 'Kickoff', c: 0, d: 0, m: true, l: [0] }, { t: 'Gather requirements', c: 0, s: 1, d: 5, dep: [0], l: [0], ck: ['Talk to the people it’s for', 'Write down what “done” means', 'List what could go wrong'] },
      { t: 'Make a plan and budget', c: 0, s: 6, d: 9, dep: [1], l: [0] }, { t: 'Plan approved', c: 0, d: 10, dep: [2], m: true, l: [0] }, { t: 'Build the first version', c: 0, s: 11, d: 24, dep: [3], l: [1], p: 3 },
      { t: 'Test and fix', c: 0, s: 25, d: 30, dep: [4], l: [1] }, { t: 'Prepare the launch', c: 0, s: 25, d: 31, dep: [4], l: [2] }, { t: 'Launch', c: 0, d: 32, dep: [5, 6], m: true, l: [2], p: 4 }, { t: 'Look back: what to do better next time', c: 0, s: 35, d: 36, dep: [7] },
    ],
  },
  {
    id: 'sprint', name: 'Software sprint', icon: 'code-xml', color: '#2bb3c0', desc: 'A two-week sprint board with a backlog, review column and labels for bugs and features.', view: 'board',
    cols: [['Backlog', '#8a94a6'], ['To do', '#5aa2ff'], ['In progress', '#4f86ff'], ['In review', '#9b6bff'], ['Done', '#34c38f', true]], labels: [['Feature', '#4f86ff'], ['Bug', '#ef5350'], ['Chore', '#8d6e63'], ['Design', '#e8467c']],
    tasks: [{ t: 'Sign-in with email link', c: 1, l: [0], p: 3, d: 9 }, { t: 'Crash when the list is empty', c: 2, l: [1], p: 4, d: 2 }, { t: 'Update dependencies', c: 0, l: [2] }, { t: 'New settings screen', c: 0, l: [3, 0] }, { t: 'Search results load slowly', c: 1, l: [1], p: 2 }, { t: 'Sprint demo', c: 1, d: 13, m: true }, { t: 'Write release notes', c: 0, l: [2], d: 13 }],
  },
  {
    id: 'event', name: 'Event planning', icon: 'party-popper', color: '#e8467c', desc: 'Everything for a party, wedding or meetup, counted back from the big day.', view: 'timeline',
    cols: [['To do', '#8a94a6'], ['Booked', '#4f86ff'], ['Confirmed', '#9b6bff'], ['Done', '#34c38f', true]], labels: [['Venue', '#ff7a45'], ['Guests', '#4f86ff'], ['Food', '#34c38f'], ['Budget', '#f7b93e']],
    tasks: [
      { t: 'Set the budget', c: 0, d: 2, l: [3], p: 3 }, { t: 'Choose the date and guest list', c: 0, s: 1, d: 5, l: [1] }, { t: 'Book the venue', c: 0, s: 6, d: 12, dep: [0, 1], l: [0], p: 3 },
      { t: 'Send invitations', c: 0, s: 13, d: 14, dep: [2], l: [1] }, { t: 'Order food and drinks', c: 0, s: 15, d: 25, dep: [2], l: [2] }, { t: 'Confirm who’s coming', c: 0, s: 26, d: 30, dep: [3], l: [1] },
      { t: 'Day-before checklist', c: 0, d: 34, dep: [4, 5], ck: ['Confirm the venue time', 'Charge the speaker and lights', 'Pick up the cake', 'Print the schedule'] }, { t: 'Event day', c: 0, d: 35, dep: [6], m: true, p: 4 }, { t: 'Send thank-you notes', c: 0, s: 36, d: 38, dep: [7], l: [1] },
    ],
  },
  {
    id: 'content', name: 'Content calendar', icon: 'newspaper', color: '#ff7a45', desc: 'Plan posts, videos and newsletters from idea to published, on a calendar.', view: 'calendar',
    cols: [['Ideas', '#8a94a6'], ['Writing', '#4f86ff'], ['Editing', '#9b6bff'], ['Scheduled', '#f7b93e'], ['Published', '#34c38f', true]], labels: [['Blog', '#4f86ff'], ['Video', '#ef5350'], ['Social', '#e8467c'], ['Newsletter', '#34c38f']],
    tasks: [{ t: 'How we started (blog post)', c: 1, l: [0], d: 3 }, { t: 'Behind the scenes video', c: 0, l: [1], d: 7 }, { t: 'Monthly newsletter', c: 0, l: [3], d: 9, repeat: { every: 1, unit: 'month' } }, { t: 'Three quick tips (social)', c: 3, l: [2], d: 1, time: '10:00' }, { t: 'Customer story interview', c: 0, l: [0], d: 14 }, { t: 'Weekly short video', c: 1, l: [1, 2], d: 5, repeat: { every: 1, unit: 'week' } }],
  },
  {
    id: 'pipeline', name: 'Sales pipeline', icon: 'piggy-bank', color: '#34c38f', desc: 'Follow leads from first contact to won or lost, with follow-up dates.', view: 'board',
    cols: [['Leads', '#8a94a6'], ['Contacted', '#5aa2ff'], ['Proposal sent', '#9b6bff'], ['Negotiating', '#f7b93e'], ['Won', '#34c38f', true], ['Lost', '#ef5350', true]], labels: [['Hot', '#ef5350'], ['Referral', '#34c38f'], ['Big deal', '#9b6bff']],
    tasks: [{ t: 'Riverside Bakery: website refresh', c: 1, l: [0], d: 2, n: 'Wants a quote by Friday.' }, { t: 'Northwind Dental: monthly plan', c: 0, l: [1], d: 5 }, { t: 'Harbor Fitness: 3 locations', c: 2, l: [2], p: 3, d: 4 }, { t: 'Maple & Co: follow up', c: 3, d: 1, p: 2 }],
  },
  {
    id: 'jobs', name: 'Job search', icon: 'briefcase', color: '#5c6bc0', desc: 'Track applications, interviews and follow-ups in one place.', view: 'board',
    cols: [['Want to apply', '#8a94a6'], ['Applied', '#5aa2ff'], ['Interviewing', '#9b6bff'], ['Offer', '#34c38f', true], ['Closed', '#8d6e63', true]], labels: [['Remote', '#2bb3c0'], ['Dream job', '#e8467c'], ['Referral', '#34c38f']],
    tasks: [{ t: 'Update my résumé', c: 0, p: 3, d: 2, ck: ['Latest job and results', 'Skills section', 'Ask a friend to read it'] }, { t: 'Product designer at a studio', c: 1, l: [0], d: 6, n: 'Follow up a week after applying.' }, { t: 'Practice interview answers', c: 0, d: 4 }, { t: 'Front-end developer (referral)', c: 2, l: [2, 1], p: 3, d: 3 }],
  },
  {
    id: 'study', name: 'Study plan', icon: 'graduation-cap', color: '#f7b93e', desc: 'Topics to learn, practice and review before an exam date.', view: 'timeline',
    cols: [['To study', '#8a94a6'], ['Studying', '#4f86ff'], ['Review', '#9b6bff'], ['Got it', '#34c38f', true]], labels: [['Reading', '#4f86ff'], ['Practice', '#ff7a45']],
    tasks: [{ t: 'Chapter 1 and notes', c: 0, s: 0, d: 2, l: [0] }, { t: 'Chapter 2 and notes', c: 0, s: 3, d: 5, dep: [0], l: [0] }, { t: 'Practice questions 1–2', c: 0, s: 6, d: 7, dep: [1], l: [1] }, { t: 'Chapter 3 and notes', c: 0, s: 8, d: 10, dep: [2], l: [0] }, { t: 'Practice exam', c: 0, s: 11, d: 12, dep: [3], l: [1], p: 3 }, { t: 'Review weak spots', c: 0, s: 13, d: 15, dep: [4] }, { t: 'Exam day', c: 0, d: 16, dep: [5], m: true, p: 4 }],
  },
  {
    id: 'move', name: 'Moving home', icon: 'house', color: '#8d6e63', desc: 'A checklist for moving, from booking movers to changing your address.', view: 'list',
    cols: [['To do', '#8a94a6'], ['Doing', '#4f86ff'], ['Done', '#34c38f', true]], labels: [['Packing', '#ff7a45'], ['Admin', '#5aa2ff']],
    tasks: [{ t: 'Book movers or a van', c: 0, d: 3, p: 3 }, { t: 'Collect boxes and tape', c: 0, d: 5, l: [0] }, { t: 'Pack room by room', c: 0, s: 8, d: 20, l: [0], ck: ['Kitchen', 'Bedroom', 'Living room', 'Bathroom', 'Label every box'] }, { t: 'Change address for bank, work and mail', c: 0, d: 18, l: [1] }, { t: 'Set up internet and power at the new place', c: 0, d: 15, l: [1] }, { t: 'Moving day', c: 0, d: 21, m: true, p: 4 }, { t: 'Clean the old place and return keys', c: 0, d: 23, dep: [5] }],
  },
];
/** Builds a new plan from a template, with dates counted from `now`. */
export function fromTemplate(tpl, now = today(), name) {
  const p = newPlan(name || tpl.name, { cols: tpl.cols, color: tpl.color, icon: tpl.icon }); p.view = tpl.view || 'board'; p.template = tpl.id;
  p.labels = (tpl.labels || []).map(([n, c]) => ({ id: uid('lb'), name: n, color: c }));
  const ids = [];
  for (const x of tpl.tasks || []) {
    const t = newTask(p, { title: x.t, col: p.cols[x.c || 0]?.id, priority: x.p || 0, labels: (x.l || []).map((i) => p.labels[i]?.id).filter(Boolean), start: x.s != null ? addDays(now, x.s) : null, due: x.d != null ? addDays(now, x.d) : null, milestone: !!x.m, notes: x.n || '', time: x.time || null, repeat: x.repeat || null, checklist: (x.ck || []).map((c) => ({ id: uid('ck'), text: c, done: false })) });
    if (t.milestone) t.start = null; ids.push(t.id); p.tasks.push(t);
  }
  (tpl.tasks || []).forEach((x, i) => { for (const d of x.dep || []) if (ids[d]) p.tasks[i].deps.push(ids[d]); });
  return p;
}
/** Makes an older or hand-edited plan safe to use. */
export function normalize(p) {
  if (!Array.isArray(p.cols) || !p.cols.length) p.cols = newPlan().cols;
  for (const k of ['tasks', 'labels', 'people']) if (!Array.isArray(p[k])) p[k] = [];
  p.filter = { q: '', who: null, label: null, priority: 0, due: null, hideDone: false, ...(p.filter || {}) }; p.sort ||= { key: 'order', dir: 1 };
  p.group = { board: 'none', list: 'col', timeline: 'none', ...(p.group || {}) }; if (!['board', 'list', 'timeline', 'calendar'].includes(p.view)) p.view = 'board';
  const cols = new Set(p.cols.map((c) => c.id));
  for (const t of p.tasks) {
    t.labels ||= []; t.deps ||= []; t.checklist ||= []; t.comments ||= []; t.notes ??= ''; t.priority ||= 0;
    if (!cols.has(t.col)) t.col = p.cols[0].id;
    if (!isDate(t.start)) t.start = null; if (!isDate(t.due)) t.due = null;
  }
  return p;
}
