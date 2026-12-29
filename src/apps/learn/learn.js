// Enterprise Learn: courses for anything, learned a little each day. Make the questions yourself (14 kinds, with
// pictures and sound), turn notes, word lists or math settings into questions, or ask AI to draft a lesson or a whole
// course, which you then check. Practise with points, a daily goal, a streak and spaced review; take tests; share
// courses as a web page, a learning-platform package or printed worksheets, or run a live class on your network.
import { h, clear, injectCSS, debounce, pickFiles, readFile } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, modal, ask, confirmDialog, toast, segmented, progress, toggle, select } from '../../core/ui.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { TYPES, questionText, expectedText, rng } from './quiz.js';
import * as M from './model.js';
import * as P from './progress.js';
import * as K from './make.js';
import { createPlayer, PLAYER_CSS } from './player.js';
import { createEditor } from './editor.js';
import { SAMPLES } from './samples.js';
import { CSS } from './learn-css.js';

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const put = (node, ...kids) => { clear(node).append(...kids.flat(9).filter((k) => k != null && k !== false)); return node; };
const keep = (el) => { el.addEventListener('keydown', (e) => e.stopPropagation()); return el; };
const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of kids) if (k != null) e.append(k); return e; };
const EXAMPLES = ['The water cycle', 'Basic French phrases', 'The planets', 'World War I', 'Fractions', 'How computers work', 'Photosynthesis', 'Spanish food words'];
const FILE_ACCEPT = '.elearn,.json,.csv,.tsv,.txt,.gift,.md';
const greeting = () => { const hr = new Date().getHours(); return hr < 5 ? 'Hello' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'; };

function ring(frac, label, { size = 76, stroke = 8, cls = 'ln-ring' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac || 0));
  const svg = S('svg', { class: cls, viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': label || `${Math.round(f * 100)}%` },
    S('circle', { class: 't', cx: size / 2, cy: size / 2, r }), S('circle', { class: 'f', cx: size / 2, cy: size / 2, r, 'stroke-dasharray': `${c * f} ${c}` }));
  if (label) { const t = S('text', { x: '50%', y: '50%', 'text-anchor': 'middle', 'dominant-baseline': 'central' }); t.textContent = label; svg.append(t); }
  return svg;
}
const stars = (n) => h('span.ln-stars', { 'aria-label': `${n} of 3 stars` }, ...[1, 2, 3].map((i) => h('span', { class: i <= n ? 'on' : '' }, icon('star', 13))));
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';

export default async function create(ctx) {
  injectCSS('learn-player', PLAYER_CSS); injectCSS('learn', CSS);
  const { project, shell, platform } = ctx;
  const blank = () => ({ courses: [], progress: P.newProgress(), active: null, results: [], prefs: {} });
  let st = project.data('learn', blank);
  let view = 'home'; let course = null; let editor = null; let editorFor = null; let player = null;
  const touch = () => project.touch('learn');
  const touchSoon = debounce(touch, 800);

  const el = h('div.ln'); const top = h('div.ln-top', { hidden: true }); const body = h('div.ln-body');
  el.append(top, body);

  /* ============================== Helpers ============================== */
  const me = () => P.activeLearner(st.progress);
  const rec = () => P.recordOf(st.progress);
  const color = (c) => M.safeColor(c?.color, M.subjectOf(c?.subject).color);
  const media = (ref) => (!ref ? '' : ref.asset ? project.assets.urlSync(ref.asset) || '' : typeof ref.src === 'string' ? ref.src : '');
  const warm = (c) => Promise.all(M.assetIds(c).map((id) => project.assets.url(id).catch(() => null)));
  const findCourse = (id) => st.courses.find((c) => c.id === id) || null;
  const lastPlayed = (c, r) => { let t = 0; for (const { lesson } of M.allLessons(c)) t = Math.max(t, r.lessons?.[lesson.id]?.last || 0); return t; };
  function addCourse(c, { open = true, edit = false } = {}) { st.courses.unshift(c); touch(); if (open) { openCourse(c.id, edit ? 'edit' : 'course'); } return c; }

  /* ============================== Views ============================== */
  function refresh() { if (player) return; if (view === 'home' || !course) renderHome(); else if (view === 'course') renderCourse(); else if (view === 'results') renderResults(); else if (view === 'edit') renderTop(); }
  function goHome() { view = 'home'; course = null; editor = null; editorFor = null; st.active = null; touchSoon(); renderHome(); }
  async function openCourse(id, v = 'course', opts = {}) {
    const c = findCourse(id); if (!c) { goHome(); return; }
    if (course !== c) { editor = null; editorFor = null; }
    course = c; st.active = c.id; touchSoon(); await warm(c);
    if (course !== c) return;
    if (v === 'edit') showEdit(opts.lesson, opts.qid); else if (v === 'results') { view = 'results'; renderResults(); } else { view = 'course'; renderCourse(); }
  }
  function setView(v) { if (!course) return; if (v === 'edit') showEdit(); else { view = v; if (v === 'results') renderResults(); else renderCourse(); } }

  function renderTop() {
    if (!course) { top.hidden = true; return; }
    top.hidden = false; const sub = M.subjectOf(course.subject);
    const seg = segmented({ cls: 'ln-tabs', value: view, onChange: (v) => setView(v), options: [
      { value: 'course', label: 'Learn', icon: 'graduation-cap', title: 'Lessons, review and tests' },
      { value: 'edit', label: 'Edit', icon: 'pencil', title: 'Write and change the questions' },
      { value: 'results', label: 'Results', icon: 'chart-column', title: 'How learners did' }] });
    put(top,
      iconBtn('arrow-left', 'All courses', () => goHome()),
      h('div.ln-crumb', h('span.ln-cbadge', { style: { '--c': color(course) } }, icon(sub.icon, 16)), h('span.ln-ctitle', { title: course.title }, course.title)),
      seg, h('span.ln-grow'),
      view === 'edit' && editor ? [iconBtn('undo-2', 'Undo (Ctrl+Z)', () => editor.undo()), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => editor.redo())] : null,
      button({ label: 'Share', icon: 'share-2', size: 'sm', title: 'A web page, a package for a learning platform, worksheets or a course file', onClick: (e) => dropdown(e.currentTarget, exportMenu(course), { minWidth: 300, alignRight: true }) }),
      button({ label: 'Live class', icon: 'radio', size: 'sm', title: 'Learners join from their own devices on this network', onClick: () => liveClass(course) }));
  }

  /* ---------------- Home ---------------- */
  function renderHome() {
    view = 'home'; course = null; top.hidden = true; body.classList.remove('ln-full');
    const p = st.progress; const learner = me(); const r = rec();
    const streak = P.streakNow(r), today = P.todayXP(r), goal = r.goal || 20;
    const due = st.courses.map((c) => ({ c, n: P.dueQuestions(c, r, Date.now(), 999).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
    const totalDue = due.reduce((n, x) => n + x.n, 0);
    const cont = st.courses.slice().sort((a, b) => lastPlayed(b, r) - lastPlayed(a, r) || b.updated - a.updated).map((c) => ({ c, next: P.continueLesson(c, r) })).find((x) => x.next);
    const name = learner.name && learner.name !== 'Me' ? `, ${learner.name}` : '';
    const sub = streak ? `You are on a ${plural(streak, 'day')} streak. Keep it going!` : r.runs ? 'Finish a lesson today to start a new streak.' : 'Learn anything, a little each day. Make a course yourself, or ask AI to make one for you.';
    const learnerBtn = h('button.ln-learner', { type: 'button', title: 'Who is learning', onclick: (e) => dropdown(e.currentTarget, learnerMenu(), { minWidth: 240, alignRight: true }) },
      h('span.ln-avatar', { style: { '--c': M.safeColor(learner.color, '#6366f1') } }, initials(learner.name)), h('span', learner.name), icon('chevron-down', 14));
    const goalRing = ring(today / goal, '', { size: 40, stroke: 5, cls: 'ln-goalring' });
    const stat = (ic, c, v, l, extra) => h('div.ln-stat', h('div.ln-stat-ic', { style: { '--c': c } }, extra || icon(ic, 20)), h('div', h('div.ln-stat-v', v), h('div.ln-stat-l', l)));
    const contCard = cont ? h('div.ln-continue', { style: { '--c': color(cont.c) } },
      h('div', h('div.ln-k', 'Continue'), h('b', cont.next.lesson.title), h('span', `${cont.c.title} · ${cont.next.unit.title}`)),
      h('button.ln-go', { type: 'button', onclick: () => { course = cont.c; play(cont.next.lesson, { c: cont.c }); } }, icon('play', 16), 'Start'))
      : h('div.ln-continue.ln-empty-continue', h('div', h('div.ln-k', st.courses.length ? 'All done' : 'Welcome'), h('b', st.courses.length ? 'Every lesson is finished. Well done!' : 'Make your first course'),
        h('span.ln-dim', st.courses.length ? 'Review what is due, or make a new course.' : 'Type a topic below, or start with a sample course.')));
    const reviewCard = h('div.ln-reviewcard', h('h3', icon('rotate-ccw', 16), totalDue ? `${plural(totalDue, 'question')} to review` : 'Review'),
      due.length ? due.slice(0, 4).map((x) => h('button.ln-rv', { type: 'button', onclick: () => review(x.c) }, h('span.ln-cbadge', { style: { '--c': color(x.c) } }, icon(M.subjectOf(x.c.subject).icon, 14)), h('b', x.c.title), h('span.ln-count', String(x.n))))
        : h('span.ln-dim', { style: { fontSize: '13px' } }, r.runs ? 'Nothing is due right now. Questions you have answered come back after 1, 2, 4, 8 days and more, so they stick.' : 'Questions you answer come back for review after a day, then less and less often.'));

    const courseCard = (c) => {
      const pr = P.courseProgress(c, r); const s = M.courseStats(c); const sb = M.subjectOf(c.subject);
      return h('button.ln-course', { type: 'button', style: { '--c': color(c) }, onclick: () => openCourse(c.id), oncontextmenu: (e) => contextMenu(e, courseMenu(c)), title: c.desc || c.title },
        h('div.ln-course-top', icon(sb.icon, 26)),
        h('div.ln-course-b', h('b', c.title), h('span.ln-meta', `${plural(s.lessons, 'lesson')} · ${plural(s.questions, 'question')}`),
          h('div.ln-pbar', h('i', { style: { width: `${Math.round(pr.percent * 100)}%` } })),
          h('div.ln-course-f', icon('star', 13), `${pr.stars} of ${pr.maxStars}`, h('span.ln-grow'), pr.due ? h('span.ln-count', { title: `${pr.due} to review` }, String(pr.due)) : null)));
    };
    const topic = keep(h('input.ln-input', { placeholder: 'A topic, like “the water cycle” or “Italian for travel”', 'aria-label': 'Course topic', maxLength: 300 }));
    const level = select({ value: st.prefs.level || 'adults', options: M.LEVELS.map((l) => ({ value: l.id, label: l.label })), onChange: (v) => { st.prefs.level = v; touchSoon(); } });
    const goAI = () => { const t = topic.value.trim(); if (!t) { topic.focus(); toast('Type a topic first.'); return; } aiCourse(t, { level: level.value }); };
    topic.addEventListener('keydown', (e) => { if (e.key === 'Enter') goAI(); });
    const tile = (ic, c, title, text, onClick) => h('button.ln-tile', { type: 'button', onclick: onClick }, h('div.ln-stat-ic', { style: { '--c': c } }, icon(ic, 18)), h('div', h('b', title), h('span', text)));
    const days = P.lastDays(r, 7); const maxXP = Math.max(goal, ...days.map((d) => d.xp));
    const dayName = (k) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' });
    const haveSample = new Set(st.courses.map((c) => c.sample).filter(Boolean));

    put(body, h('div.ln-wrap',
      h('div.ln-hero', h('div.ln-logo', icon('graduation-cap', 28)), h('div', h('h1', `${greeting()}${name}`), h('p', sub)), h('span.ln-grow'), learnerBtn),
      h('div.ln-stats',
        stat('flame', '#f97316', String(streak), streak === 1 ? 'day streak' : 'days in a row'),
        stat(null, '#f59e0b', `${today} / ${goal}`, today >= goal ? 'Daily goal done' : 'XP today', goalRing),
        stat('zap', '#8b5cf6', r.xp.toLocaleString(), 'XP in all'),
        stat('rotate-ccw', '#0ea5e9', String(totalDue), 'to review')),
      h('div.ln-row2', contCard, reviewCard),
      h('div.ln-sec', h('div.ln-sech', h('h2', 'Your courses'), h('span.ln-grow'),
        button({ label: 'Open a file', icon: 'folder-open', size: 'sm', variant: 'ghost', title: 'An Enterprise course (.elearn), a spreadsheet of questions (.csv), a word list or GIFT questions', onClick: () => importFile() })),
        h('div.ln-courses', ...st.courses.map(courseCard), h('button.ln-course.ln-course-new', { type: 'button', onclick: () => newBlankCourse() }, icon('plus', 22), h('b', 'New course')))),
      h('div.ln-sec', h('div.ln-sech', h('h2', 'Make a course')),
        h('div.ln-make',
          h('div.ln-aibox', h('h3', icon('sparkles', 16), 'Ask AI to make a course'),
            h('p', ai.hasAny('chat') ? 'AI plans the units and lessons and writes the questions. You check them and change anything before learners see them.' : 'Set up an AI model in Enterprise AI (it can run on this computer for free) and AI drafts whole courses for you to check.'),
            h('div.ln-airow', topic, level, button({ label: 'Make it', icon: 'wand-sparkles', variant: 'primary', onClick: goAI })),
            h('div.ln-chips', ...EXAMPLES.map((x) => h('button.ln-chip', { type: 'button', onclick: () => { topic.value = x; goAI(); } }, x)))),
          h('div.ln-tiles',
            tile('pencil', '#6366f1', 'Start from scratch', 'Write your own questions: 14 kinds to choose from.', () => newBlankCourse()),
            tile('list-checks', '#10b981', 'From notes or a word list', 'Paste notes, or words and meanings, and get questions.', () => notesMaker(null)),
            tile('calculator', '#f59e0b', 'Math practice', 'Times tables, fractions, telling the time and more.', () => mathMaker(null)),
            tile('folder-open', '#64748b', 'Open a file', 'A course file, a spreadsheet of questions or GIFT.', () => importFile())))),
      h('div.ln-sec', h('div.ln-sech', h('h2', 'Sample courses'), h('span.ln-muted', { style: { fontSize: '13px' } }, 'Ready to learn from, and yours to change')),
        h('div.ln-samples', ...SAMPLES.map((s) => { const sb = M.subjectOf(s.subject); return h('button.ln-sample', { type: 'button', style: { '--c': sb.color }, onclick: () => addSample(s.id) },
          h('span.ln-cbadge', icon(sb.icon, 16)), h('div', h('b', s.title), h('span', haveSample.has(s.id) ? 'Added · open it again or add a fresh copy' : s.desc))); }))),
      h('div.ln-sec', h('div.ln-week',
        h('div.ln-card', h('h3', 'This week'), h('div.ln-bars', ...days.map((d, i) => h('div', { class: ['ln-bar', d.xp && 'on', i === days.length - 1 && 'today'].filter(Boolean).join(' '), title: `${d.xp} XP` },
          h('i', { style: { height: `${Math.max(4, (d.xp / maxXP) * 100)}%` } }), h('span', dayName(d.day)))))),
        h('div.ln-card', h('h3', 'Milestones'), h('div.ln-badges', ...P.milestones(r).map((m) => h('div', { class: 'ln-badge' + (m.done ? ' on' : '') }, icon(m.icon, 15), m.label))))))));
  }

  function learnerMenu() {
    const p = st.progress; const cur = me();
    return [{ header: 'Who is learning' },
      ...p.learners.map((l) => ({ label: l.name, checked: l.id === cur.id, onClick: () => { p.active = l.id; touch(); refresh(); toast(`Learning as ${l.name}.`); } })), '-',
      { label: 'Add a learner…', icon: 'user-plus', onClick: async () => { const v = await ask({ title: 'Add a learner', label: 'Name', placeholder: 'For example Sam' }); if (v?.trim()) { const l = P.addLearner(p, v.trim()); p.active = l.id; touch(); refresh(); } } },
      { label: `Rename “${cur.name}”…`, icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename', value: cur.name }); if (v?.trim()) { cur.name = v.trim().slice(0, 40); touch(); refresh(); } } },
      { label: 'Daily goal', icon: 'target', submenu: P.GOALS.map((g) => ({ label: `${g.label}: ${g.xp} XP a day`, checked: rec().goal === g.xp, onClick: () => { rec().goal = g.xp; touch(); refresh(); } })) },
      { label: 'Start again from zero…', icon: 'rotate-ccw', onClick: async () => { if (await confirmDialog({ title: `Clear ${cur.name}’s progress?`, message: 'XP, the streak, stars and review dates are cleared for every course. Courses are kept.', okLabel: 'Clear progress', danger: true })) { delete p.by[cur.id]; P.recordOf(p, cur.id); touch(); refresh(); } } },
      p.learners.length > 1 ? { label: `Remove “${cur.name}”…`, icon: 'trash-2', danger: true, onClick: async () => {
        if (!(await confirmDialog({ title: `Remove ${cur.name}?`, message: 'Their progress is deleted. Courses are kept.', okLabel: 'Remove', danger: true }))) return;
        p.learners = p.learners.filter((l) => l.id !== cur.id); delete p.by[cur.id]; p.active = p.learners[0]?.id || null; touch(); refresh();
      } } : null].filter(Boolean);
  }

  const courseMenu = (c) => [
    { label: 'Open', icon: 'graduation-cap', onClick: () => openCourse(c.id) },
    { label: 'Edit', icon: 'pencil', onClick: () => openCourse(c.id, 'edit') },
    { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename the course', value: c.title }); if (v?.trim()) { c.title = v.trim().slice(0, 140); c.updated = Date.now(); touch(); refresh(); } } },
    { label: 'Make a copy', icon: 'copy', onClick: () => { const x = M.cloneCourse(c); x.title = `${c.title} (copy)`; delete x.sample; st.courses.splice(st.courses.indexOf(c) + 1, 0, x); touch(); refresh(); } }, '-',
    { label: 'Share or export', icon: 'share-2', submenu: () => exportMenu(c) },
    { label: 'Run a live class…', icon: 'radio', onClick: () => liveClass(c) }, '-',
    { label: 'Clear my progress in this course…', icon: 'rotate-ccw', onClick: () => resetCourse(c) },
    { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deleteCourse(c) }];
  async function resetCourse(c) {
    if (!(await confirmDialog({ title: `Clear your progress in “${c.title}”?`, message: 'Stars and review dates for this course are cleared for the current learner.', okLabel: 'Clear', danger: true }))) return;
    const r = rec(); for (const { lesson } of M.allLessons(c)) { delete r.lessons[lesson.id]; for (const q of lesson.questions) delete r.cards[q.id]; }
    touch(); refresh();
  }
  async function deleteCourse(c) {
    if (!(await confirmDialog({ title: `Delete “${c.title}”?`, message: `${plural(M.courseStats(c).questions, 'question')} in ${plural(M.courseStats(c).lessons, 'lesson')} are deleted.`, okLabel: 'Delete course', danger: true }))) return;
    const i = st.courses.indexOf(c); if (i < 0) return; st.courses.splice(i, 1); touch(); if (course === c) goHome(); else refresh();
    toast(`Deleted “${c.title}”.`, { action: { label: 'Undo', onClick: () => { st.courses.splice(Math.min(i, st.courses.length), 0, c); touch(); refresh(); } } });
  }
  function addSample(id) {
    const s = SAMPLES.find((x) => x.id === id); if (!s) return;
    const have = st.courses.find((c) => c.sample === id);
    if (have) { dropdownAt(have, s); return; }
    const c = s.build(); addCourse(c); toast(`“${c.title}” is ready. It is your copy: change anything you like.`, { kind: 'ok' });
    learn.signal?.('learn.sample');
  }
  function dropdownAt(have, s) {
    modal({ title: s.title, icon: 'graduation-cap', body: h('p', 'You already have this sample course. Open it, or add a fresh copy (your progress in the first one stays).'),
      actions: [{ label: 'Add a fresh copy', onClick: () => { addCourse(s.build()); } }, { label: 'Open it', primary: true, onClick: () => openCourse(have.id) }] });
  }
  async function newBlankCourse(title) {
    const name = title ?? (await ask({ title: 'New course', label: 'What is it about?', placeholder: 'For example Kitchen French', okLabel: 'Make the course' }));
    if (!name?.trim()) return null;
    const c = M.newCourse(name.trim().slice(0, 140), { level: st.prefs.level || 'adults' }); addCourse(c, { edit: true });
    return c;
  }

  /* ---------------- Course map ---------------- */
  function renderCourse() {
    if (!course) return renderHome();
    view = 'course'; renderTop(); body.classList.remove('ln-full');
    const c = course; const r = rec(); const pr = P.courseProgress(c, r); const nxt = P.continueLesson(c, r);
    const tile = (u, l, li) => {
      const s = P.lessonState(c, l, r); const empty = !l.questions.length; const locked = s.state === 'locked';
      return h('button.ln-ls', { type: 'button', class: [s.state === 'done' && 'done', nxt?.lesson === l && 'next'].filter(Boolean).join(' '), disabled: empty || locked,
        title: locked ? 'Finish the lesson before this one to open it' : empty ? 'This lesson has no questions yet' : '', onclick: () => play(l),
        oncontextmenu: (e) => contextMenu(e, lessonMenu(l)) },
      h('span.ln-ls-n', s.state === 'done' ? icon('check', 18) : locked ? icon('lock', 16) : String(li + 1)),
      h('div.ln-ls-b', h('b', l.title), h('span', empty ? 'No questions yet' : `${plural(l.questions.length, 'question')}${l.settings?.mode === 'test' ? ' · test' : ''}`), s.state === 'done' ? h('div', stars(s.stars)) : null),
      s.due ? h('span.ln-count', { title: `${s.due} to review` }, String(s.due)) : null);
    };
    const units = c.units.map((u, ui) => {
      const withQ = u.lessons.filter((l) => l.questions.length); const done = withQ.filter((l) => r.lessons?.[l.id]?.stars).length;
      return h('section.ln-unit', h('div.ln-unit-h', h('span.ln-unit-n', `Unit ${ui + 1}`), h('h2', u.title), withQ.length ? h('span.ln-unit-p', `${done} of ${withQ.length} done`) : null),
        u.lessons.length ? h('div.ln-lessons', ...u.lessons.map((l, li) => tile(u, l, li))) : h('div.ln-emptyunit', 'No lessons yet.'));
    });
    const anyQ = M.courseStats(c).questions > 0;
    put(body, h('div.ln-wrap', { style: { '--c': color(c) } }, h('div.ln-map',
      h('div', anyQ ? units : h('div.ln-emptyunit', { style: { padding: '28px' } }, h('b', 'This course has no questions yet. '), 'Open Edit to write some, or let AI or the makers draft them.', h('div', { style: { marginTop: '10px' } }, button({ label: 'Edit the course', icon: 'pencil', variant: 'primary', onClick: () => showEdit() })))),
      h('aside.ln-side',
        h('div.ln-side-card', h('div.ln-side-top', ring(pr.percent, `${Math.round(pr.percent * 100)}%`), h('div', h('b', `${pr.done} of ${plural(pr.total, 'lesson')}`), h('div.ln-muted', `${pr.stars} of ${pr.maxStars} stars`))),
          nxt ? button({ label: `Continue: ${nxt.lesson.title}`, icon: 'play', variant: 'primary', cls: 'ln-wide', onClick: () => play(nxt.lesson) }) : null,
          button({ label: pr.due ? `Review (${pr.due} due)` : 'Review', icon: 'rotate-ccw', cls: 'ln-wide', disabled: !anyQ, onClick: () => review(c) }),
          button({ label: 'Flashcards', icon: 'layers', cls: 'ln-wide', disabled: !anyQ, onClick: () => flashcards(c) }),
          button({ label: 'Quick test', icon: 'timer', cls: 'ln-wide', disabled: !anyQ, title: '10 questions from the whole course, scored at the end', onClick: () => quickTest(c) })),
        c.desc ? h('div.ln-side-card', h('h3', 'About this course'), h('div.ln-desc', c.desc)) : null,
        h('div.ln-side-card', h('h3', 'Teach'),
          button({ label: 'Edit the course', icon: 'pencil', cls: 'ln-wide', onClick: () => showEdit() }),
          button({ label: 'Run a live class', icon: 'radio', cls: 'ln-wide', disabled: !anyQ, onClick: () => liveClass(c) }),
          button({ label: 'Share or export', icon: 'share-2', iconRight: 'chevron-down', cls: 'ln-wide', onClick: (e) => dropdown(e.currentTarget, exportMenu(c), { minWidth: 300 }) }),
          button({ label: 'Print worksheets', icon: 'printer', cls: 'ln-wide', disabled: !anyQ, onClick: () => worksheet(c) }))))));
  }
  const lessonMenu = (l) => [
    { label: 'Practise', icon: 'play', disabled: !l.questions.length, onClick: () => play(l, { mode: 'practice' }) },
    { label: 'Take as a test', icon: 'timer', disabled: !l.questions.length, onClick: () => play(l, { mode: 'test' }) },
    { label: 'Flashcards', icon: 'layers', disabled: !l.questions.length, onClick: () => play(l, { mode: 'cards', kind: 'cards' }) }, '-',
    { label: 'Edit', icon: 'pencil', onClick: () => showEdit(l.id) },
    { label: 'Run a live class with this lesson…', icon: 'radio', disabled: !l.questions.length, onClick: () => liveClass(course, l) },
    { label: 'Print a worksheet…', icon: 'printer', disabled: !l.questions.length, onClick: () => worksheet(course, l) }];

  /* ---------------- Editor ---------------- */
  async function showEdit(lessonId, qid) {
    if (!course) return; view = 'edit';
    if (!editor || editorFor !== course) {
      await warm(course);
      editor = createEditor({ project, course, media, touch: () => { course.updated = Date.now(); touchSoon(); }, play: (l, o = {}) => play(l, { record: false, ...o }),
        makers: { topic: (l) => aiQuestions(l), notes: (l) => notesMaker(l), math: (l) => mathMaker(l) }, onCourseChanged: () => renderTop() });
      editorFor = course;
    }
    if (lessonId) editor.open(lessonId, qid || null);
    body.classList.add('ln-full'); put(body, editor.el); renderTop();
  }

  /* ---------------- Results ---------------- */
  function renderResults() {
    if (!course) return renderHome();
    view = 'results'; renderTop(); body.classList.remove('ln-full');
    const c = course; const runs = (st.results || []).filter((x) => x.courseId === c.id).sort((a, b) => b.when - a.when);
    const people = st.progress.learners.map((l) => { const r = P.recordOf(st.progress, l.id); return { l, r, pr: P.courseProgress(c, r) }; });
    const local = h('div.ln-card', h('h3', 'Learners on this computer'), h('div.ln-tablewrap', { style: { borderTop: 0 } }, h('table.ln-table',
      h('thead', h('tr', h('th', 'Learner'), h('th', 'Lessons done'), h('th', 'Stars'), h('th', 'To review'), h('th', 'Last practised'))),
      h('tbody', ...people.map(({ l, r, pr }) => { const t = lastPlayed(c, r); return h('tr', h('td', l.name), h('td', `${pr.done} of ${pr.total}`), h('td', `${pr.stars} of ${pr.maxStars}`), h('td', String(pr.due)), h('td', t ? new Date(t).toLocaleString() : '—')); })))));
    const runCard = (run, i) => {
      const lesson = M.lessonById(c, run.lessonId)?.lesson; const qids = lesson ? lesson.questions.map((q) => q.id) : [...new Set(run.students.flatMap((s) => s.answers.map((a) => a.qid)))];
      const qOf = (id) => lesson?.questions.find((q) => q.id === id) || M.questionById(c, id)?.q;
      const pending = run.students.reduce((n, s) => n + s.answers.filter((a) => a.pending).length, 0);
      const avg = run.students.length ? Math.round(run.students.reduce((n, s) => n + (s.percent || 0), 0) / run.students.length) : 0;
      const box = h('div.ln-tablewrap'); let open = i === 0; // the newest run starts open
      const draw = () => put(box, h('table.ln-table',
        h('thead', h('tr', h('th', 'Learner'), h('th', 'Score'), h('th', 'Time'), ...qids.map((id, i) => h('th', { title: qOf(id) ? questionText(qOf(id), { answers: false }).slice(0, 300) : '' }, `Q${i + 1}`)))),
        h('tbody', ...run.students.map((s) => h('tr', h('td', s.name), h('td', `${s.percent ?? 0}%`), h('td', s.ms ? `${Math.round(s.ms / 60000) || '<1'} min` : '—'),
          ...qids.map((id) => { const a = s.answers.find((x) => x.qid === id); if (!a) return h('td', h('span.ln-cell.none', '·'));
            const k = a.pending ? 'wait' : a.correct ? 'ok' : 'no';
            return h('td', h('span', { class: `ln-cell ${k}`, title: `${a.given || '(no answer)'}${a.pending ? ' · click to mark' : ''}`, onclick: a.pending || qOf(id)?.type === 'open' ? () => markAnswer(run, s, a, qOf(id), draw) : null }, a.pending ? '?' : a.correct ? '✓' : '✗')); }))))));
      const head = h('div.ln-run-h', { onclick: () => { open = !open; box.hidden = !open; if (open) draw(); } },
        icon(run.kind === 'class' ? 'radio' : 'file-down', 16), h('b', `${run.title || lesson?.title || 'Lesson'} · ${new Date(run.when).toLocaleString()}`),
        h('span.ln-muted', `${plural(run.students.length, 'learner')} · average ${avg}%`), pending ? h('span.ln-count', { title: 'Written answers to mark' }, String(pending)) : null,
        iconBtn('ellipsis', 'More', (e) => { e.stopPropagation(); dropdown(e.currentTarget, [
          { label: 'Save as a spreadsheet (CSV)', icon: 'table', onClick: () => resultsCSV(run, qids) },
          { label: 'Delete these results…', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmDialog({ title: 'Delete these results?', okLabel: 'Delete', danger: true })) { st.results = st.results.filter((x) => x !== run); touch(); renderResults(); } } }], { alignRight: true }); }, { size: 'sm' }));
      box.hidden = !open; if (open) draw(); return h('div.ln-run', head, box);
    };
    put(body, h('div.ln-wrap',
      h('div.ln-sech', h('h2', 'Results'), h('span.ln-grow'),
        button({ label: 'Add results files', icon: 'upload', size: 'sm', title: 'Results that learners saved from the course web page', onClick: () => importResults() }),
        button({ label: 'Run a live class', icon: 'radio', size: 'sm', variant: 'primary', onClick: () => liveClass(c) })),
      local,
      h('div.ln-sec', h('div.ln-sech', h('h2', 'From classes and shared lessons')),
        runs.length ? h('div.ln-runs', ...runs.map(runCard)) : h('div.ln-res-empty', icon('chart-column', 30), h('b', 'No class results yet'),
          h('span', 'Run a live class, or share the course as a web page: learners save a results file at the end, and you add it here.'))),
      h('p.ln-help', { style: { marginTop: '14px' } }, 'Results files are made on learners’ own devices, so a determined learner could change one. Live classes are checked on this computer.')));
  }
  async function markAnswer(run, s, a, q, redraw) {
    const score = { v: a.pending ? null : a.score ?? (a.correct ? 1 : 0) };
    const seg = segmented({ value: score.v == null ? '' : score.v >= 1 ? '1' : score.v > 0 ? '0.5' : '0', options: [{ value: '1', label: 'Right', icon: 'check' }, { value: '0.5', label: 'Partly' }, { value: '0', label: 'Wrong', icon: 'x' }], onChange: (v) => { score.v = +v; } });
    const note = h('div.ln-help');
    const aiBtn = ai.hasAny('chat') ? button({ label: 'Suggest a mark', icon: 'sparkles', size: 'sm', onClick: async () => {
      aiBtn.disabled = true; note.textContent = 'Thinking…';
      try { const m = K.readMark(await ai.complete(K.markPrompt({ q: q || { prompt: '' }, answer: a.given, course }), { temperature: 0.2, maxTokens: 200 })); if (!m) throw new Error('no mark came back'); note.textContent = `Suggestion: ${Math.round(m.score * 100)}%. ${m.comment} You decide.`; seg.set(m.score >= 0.75 ? '1' : m.score >= 0.25 ? '0.5' : '0'); score.v = m.score >= 0.75 ? 1 : m.score >= 0.25 ? 0.5 : 0; }
      catch (e) { note.textContent = 'AI could not suggest a mark: ' + (e.message || e); } finally { aiBtn.disabled = false; }
    } }) : null;
    modal({ title: `Mark ${s.name}’s answer`, icon: 'pencil', width: 560, body: h('div.ln-set',
      h('div.ln-f', h('div.ln-flabel', 'Question'), h('div', q ? (q.prompt || questionText(q, { answers: false })) : '(question not in the course any more)')),
      q?.sample ? h('div.ln-f', h('div.ln-flabel', 'A good answer'), h('div.ln-dim', q.sample)) : null,
      h('div.ln-f', h('div.ln-flabel', 'Their answer'), h('div', { style: { whiteSpace: 'pre-wrap' } }, a.given || '(no answer)')),
      h('div.ln-row', seg, aiBtn), note),
    actions: [{ label: 'Cancel' }, { label: 'Save the mark', primary: true, onClick: () => {
      if (score.v == null) { toast('Choose Right, Partly or Wrong.'); return false; }
      a.score = score.v; a.correct = score.v >= 1; delete a.pending; recount(s); touch(); redraw(); renderResults();
    } }] });
  }
  function recount(s) { const counted = s.answers.filter((a) => !a.pending && a.correct != null); const got = counted.reduce((n, a) => n + (a.score ?? (a.correct ? 1 : 0)), 0); s.right = counted.filter((a) => a.correct).length; s.counted = counted.length; s.percent = counted.length ? Math.round((got / counted.length) * 100) : 0; }
  async function resultsCSV(run, qids) {
    const esc = (v) => { const t = String(v ?? ''); return /[",\n;]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? "'" : '') + t.replace(/"/g, '""')}"` : t; };
    const rows = [['Learner', 'Score %', 'Minutes', ...qids.map((_, i) => `Q${i + 1}`)], ...run.students.map((s) => [s.name, s.percent ?? 0, s.ms ? Math.round(s.ms / 6000) / 10 : '', ...qids.map((id) => { const a = s.answers.find((x) => x.qid === id); return !a ? '' : a.pending ? '?' : a.score ?? (a.correct ? 1 : 0); })])];
    await platform.download(new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }), `${(run.title || 'Results').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)} results.csv`);
  }

  /* ============================== Playing ============================== */
  function speechOK() {
    if (ai.resolve?.('stt')) return Promise.resolve(true);
    if (localStorage.getItem('enterprise.learn.speech') === 'ok') return Promise.resolve(true);
    return import('../../ai/ml.js').then((m) => m.mlBundled()).catch(() => false)
      .then((bundled) => confirmDialog({ title: 'Check speaking on this computer?', message: 'Enterprise turns what you say into text with a speech model that runs on this computer, so your voice is not sent anywhere.' + (bundled ? ' The model comes with Enterprise, so this works offline.' : ' The model is about 80 MB and is downloaded once.'), okLabel: bundled ? 'Listen' : 'Download and listen' }))
      .then((ok) => { if (ok) localStorage.setItem('enterprise.learn.speech', 'ok'); return ok; });
  }
  const listenFn = () => (navigator.mediaDevices?.getUserMedia && window.MediaRecorder ? (lang) => {
    let rc = null, stream = null, stopped = false, timer = null;
    const done = (async () => {
      if (!(await speechOK())) throw new Error('speech checking was not turned on');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return ''; }
      const chunks = []; rc = new MediaRecorder(stream); const ended = new Promise((res) => { rc.onstop = res; });
      rc.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rc.start(); timer = setTimeout(() => { if (rc.state === 'recording') rc.stop(); }, 12000);
      await ended; clearTimeout(timer); stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: rc.mimeType || 'audio/webm' }); if (blob.size < 400) return '';
      const out = await ai.transcribe({ audio: blob, language: String(lang || 'en').split('-')[0] });
      return out?.text || '';
    })();
    return { stop: () => { stopped = true; if (rc?.state === 'recording') rc.stop(); }, done };
  } : undefined);
  function responseText(q, resp) {
    try {
      const txt = (id, list) => list?.find((x) => x.id === id)?.text ?? '';
      switch (q.type) {
        case 'choice': return txt(resp, q.choices);
        case 'multi': return (resp || []).map((id) => txt(id, q.choices)).join('; ');
        case 'truefalse': return resp === true ? 'True' : resp === false ? 'False' : '';
        case 'order': return (resp || []).map((id) => txt(id, q.items)).join(' → ');
        case 'words': return (resp || []).join(' ');
        case 'blanks': return (resp || []).join(' / ');
        case 'match': return Object.entries(resp || {}).map(([l, r]) => `${txt(l, q.pairs.map((p) => ({ id: p.id, text: p.left })))} → ${typeof r === 'string' ? (q.pairs.find((p) => p.id === r)?.right ?? r) : ''}`).join('; ');
        case 'sort': return Object.entries(resp || {}).map(([i, g]) => `${txt(i, q.groups.flatMap((x) => x.items))} → ${q.groups.find((x) => x.id === g)?.name || ''}`).join('; ');
        default: return typeof resp === 'string' || typeof resp === 'number' ? String(resp) : resp?.text || '';
      }
    } catch { return ''; }
  }
  const explainFn = (c) => async ({ q, response, result }) => (await ai.complete(K.explainPrompt({ q, given: responseText(q, response), expected: result?.expected || expectedText(q), course: c }), { temperature: 0.4, maxTokens: 200 })).trim();

  /** Play a lesson. record: save XP, stars and review dates (not when an author tries a lesson). kind: lesson, review, cards or test. */
  async function play(lesson, { mode, record = true, kind = 'lesson', c = course, next = true } = {}) {
    if (!lesson || !c) return; closePlayer(false); await warm(c);
    const host = h('div.ln-play'); el.append(host);
    let firstTotal = null;
    const nx = next && record && kind === 'lesson' ? M.allLessons(c).slice(M.allLessons(c).findIndex((x) => x.lesson.id === lesson.id) + 1).find((x) => x.lesson.questions.length) : null;
    const pl = createPlayer(host, {
      lesson, mode, course: { title: c.title, lang: c.lang, target: c.target, color: color(c), readAloud: !!c.readAloud },
      media, listen: listenFn(), explain: ai.hasAny('chat') ? explainFn(c) : undefined,
      onFinish: async (S) => {
        if (!record) return null;
        let m = S.mode; if (firstTotal == null) firstTotal = S.total; else if (S.total < firstTotal && m === 'practice') m = 'review';
        if (m === 'test' && S.passMark && !S.passed) m = 'review'; // a test counts as done once it is passed
        const res = P.recordRun(st.progress, { lessonId: kind === 'lesson' ? S.lessonId : null, mode: m, answers: S.answers.filter((a) => a.type !== 'open' || a.correct != null).map((a) => ({ qid: a.qid, correct: a.final ?? a.correct, firstTry: !!a.firstTry })) });
        touch(); learn.signal?.(kind === 'review' ? 'learn.review' : 'learn.lesson');
        return res;
      },
      onExit: () => closePlayer(),
      next: nx ? { label: 'Next lesson', run: () => play(nx.lesson, { c }) } : undefined,
    });
    player = { pl, host }; pl.focus?.();
  }
  function closePlayer(redraw = true) { if (!player) return; player.pl.destroy(); player.host.remove(); player = null; if (redraw) refresh(); }
  function review(c) {
    const r = rec(); let due = P.dueQuestions(c, r, Date.now(), 20).map((x) => x.q);
    if (!due.length) {
      const seen = M.allLessons(c).flatMap((x) => x.lesson.questions).filter((q) => r.cards?.[q.id] && q.type !== 'open');
      const pool = seen.length >= 5 ? seen : M.allLessons(c).flatMap((x) => x.lesson.questions).filter((q) => q.type !== 'open');
      due = pool.sort(() => Math.random() - 0.5).slice(0, 10);
      if (!due.length) { toast('This course has no questions to review yet.'); return; }
      toast('Nothing is due yet, so here is a mix to keep it fresh.');
    }
    course = c; play({ id: 'review-' + c.id, title: 'Review', settings: { shuffle: true, retry: true }, questions: due }, { mode: 'review', kind: 'review', c });
  }
  function flashcards(c, l) {
    const qs = (l ? l.questions : M.allLessons(c).flatMap((x) => x.lesson.questions)).filter((q) => q.type !== 'open' && q.type !== 'hotspot');
    if (!qs.length) { toast('There are no questions to turn into cards.'); return; }
    play({ id: 'cards-' + c.id, title: l ? l.title : `${c.title}: flashcards`, settings: { shuffle: true, pick: Math.min(30, qs.length) }, questions: qs }, { mode: 'cards', kind: 'cards', c });
  }
  function quickTest(c) {
    const qs = M.allLessons(c).flatMap((x) => x.lesson.questions).filter((q) => q.type !== 'flashcard' && q.type !== 'speak');
    if (!qs.length) { toast('There are no questions for a test yet.'); return; }
    play({ id: 'test-' + c.id, title: `${c.title}: quick test`, settings: { mode: 'test', shuffle: true, pick: Math.min(10, qs.length), passMark: 70 }, questions: qs }, { mode: 'test', kind: 'test', c });
  }

  /* ============================== Making questions ============================== */
  /** Show questions before they are added; the person keeps the ones they want. Resolves to the kept list (or null). */
  function reviewQuestions(qs, { title = 'Check the questions', okLabel = 'Add', note } = {}) {
    return new Promise((resolve) => {
      const keepSet = new Set(qs.map((q) => q.id)); let done = false;
      const okBtn = h('span');
      const label = () => `${okLabel} ${plural(keepSet.size, 'question')}`;
      const list = h('div.ln-review-list', ...qs.map((q) => {
        const row = h('div.ln-rq'); const mark = h('button.ln-mark.on', { type: 'button', title: 'Keep this question', 'aria-pressed': 'true' }, icon('check', 15));
        mark.onclick = () => { const on = !keepSet.has(q.id); if (on) keepSet.add(q.id); else keepSet.delete(q.id); mark.classList.toggle('on', on); mark.setAttribute('aria-pressed', String(on)); row.classList.toggle('off', !on); okBtn.textContent = label(); };
        row.append(mark, h('pre', questionText(q, { answers: true }))); return row;
      }));
      okBtn.textContent = label();
      const m = modal({ title, icon: 'list-checks', width: 680, body: h('div.ln-set', note ? h('p.ln-help', note) : h('p.ln-help', 'Untick any question you do not want. You can change the rest in the editor afterwards.'), list),
        onClose: () => { if (!done) { done = true; resolve(null); } },
        actions: [{ label: 'Cancel' }, { label: 'Add', primary: true, onClick: () => { done = true; resolve(qs.filter((q) => keepSet.has(q.id))); } }] });
      const prim = m.box.querySelector('.modal-foot .btn-primary span'); if (prim) { prim.replaceWith(okBtn); }
    });
  }
  /** Add made questions to a lesson in the open editor, or to a new course when there is none. */
  async function addMade(qs, lesson, { courseTitle, lessonTitle, subject } = {}) {
    if (!qs?.length) return;
    if (lesson && course && editor && editorFor === course) { editor.addQuestions(qs, lesson); toast(`Added ${plural(qs.length, 'question')}.`, { kind: 'ok' }); return; }
    const c = M.newCourse(courseTitle || 'New course', { subject: subject || 'other', level: st.prefs.level || 'adults' });
    c.units[0].lessons[0].title = lessonTitle || 'Lesson 1'; c.units[0].lessons[0].questions = qs;
    addCourse(c, { edit: true }); toast(`Made “${c.title}” with ${plural(qs.length, 'question')}.`, { kind: 'ok' });
  }
  function needAI(then) {
    if (ai.hasAny('chat')) return true;
    modal({ title: 'Set up AI first', icon: 'sparkles', body: h('div.ln-set', h('p', 'AI can draft questions and whole courses once a model is set up. It can run on this computer for free, or you can add a key from an AI company.'),
      h('p.ln-dim', 'Until then, you can write questions yourself or make them from notes, word lists and math settings without AI.')),
    actions: [{ label: then ? 'Make them without AI' : 'Close', onClick: () => then?.() }, { label: 'Set up AI', primary: true, onClick: () => shell.open?.('ai') }] });
    return false;
  }
  const chipSet = (all, chosen, labelOf) => {
    const set = new Set(chosen); const box = h('div.ln-chips');
    for (const t of all) { const b = h('button.ln-chip', { type: 'button', 'aria-pressed': String(set.has(t)), onclick: () => { if (set.has(t)) set.delete(t); else set.add(t); b.setAttribute('aria-pressed', String(set.has(t))); b.style.borderColor = set.has(t) ? 'var(--accent)' : ''; b.style.color = set.has(t) ? 'var(--text)' : ''; } }, labelOf(t)); if (set.has(t)) { b.style.borderColor = 'var(--accent)'; b.style.color = 'var(--text)'; } box.append(b); }
    box.get = () => all.filter((t) => set.has(t)); return box;
  };

  /** AI questions for a lesson in the editor. */
  function aiQuestions(lesson) {
    if (!needAI(() => notesMaker(lesson))) return;
    const c = course; const topic = h('input.ln-in', { value: lesson.questions.length ? lesson.title : `${c.title}: ${lesson.title}`, maxLength: 300 });
    const count = select({ value: '8', options: ['4', '6', '8', '10', '12', '15'].map((v) => ({ value: v, label: `${v} questions` })) });
    const types = chipSet(K.AI_TYPES, K.typesFor(c.subject), (t) => TYPES[t].label);
    const notes = keep(h('textarea.ln-ta', { rows: 4, placeholder: 'Optional: paste notes or a text, and the questions will be about it', maxLength: 20000 }));
    modal({ title: 'Make questions with AI', icon: 'sparkles', width: 600, body: h('div.ln-set',
      h('div.ln-f', h('div.ln-flabel', 'About'), topic), h('div.ln-row', count),
      h('div.ln-f', h('div.ln-flabel', 'Kinds of question'), types),
      h('div.ln-f', h('div.ln-flabel', 'From your notes (optional)'), notes),
      h('p.ln-help', 'You see every question before it is added, and each one is marked until you check it.')),
    actions: [{ label: 'Cancel' }, { label: 'Write the questions', icon: 'sparkles', primary: true, onClick: () => {
      const kinds = types.get(); if (!kinds.length) { toast('Choose at least one kind of question.'); return false; }
      runAI({ topic: topic.value.trim() || lesson.title, notes: notes.value.trim(), count: +count.value, types: kinds, course: c, avoid: lesson.questions.map((q) => questionText(q, { answers: false })) }, lesson);
    } }] });
  }
  async function runAI(spec, lesson) {
    const pr = progress({ title: 'Writing questions…', cancellable: true }); let qs = [];
    try { qs = K.readQuestions(await ai.complete(K.questionsPrompt(spec), { temperature: 0.6, maxTokens: 3500, signal: pr.signal })); }
    catch (e) { pr.close(); if (!pr.cancelled) toast('AI could not write questions: ' + (e.message || e), { kind: 'error', ms: 6000 }); return; }
    pr.close();
    if (!qs.length) { toast('The AI reply had no questions Enterprise could use. Try again, or try fewer kinds of question.', { kind: 'warn', ms: 6000 }); return; }
    const kept = await reviewQuestions(qs, { title: `${plural(qs.length, 'question')} from AI` }); if (kept?.length) addMade(kept, lesson);
  }

  /** A whole course from a topic: AI plans it, the person changes the plan, AI writes each lesson's questions. */
  async function aiCourse(topicText, { level } = {}) {
    if (!needAI(() => newBlankCourse(topicText))) return;
    const lv = select({ value: level || st.prefs.level || 'adults', options: M.LEVELS.map((l) => ({ value: l.id, label: l.label })) });
    const lang = select({ value: st.prefs.lang || 'en', options: K.LANGS.map((l) => ({ value: l.id, label: l.label })) });
    const target = select({ value: '', options: [{ value: '', label: 'No other language' }, ...K.LANGS.map((l) => ({ value: l.id, label: l.label }))] });
    const guess = K.LANGS.find((l) => new RegExp(`\\b${l.label}\\b`, 'i').test(topicText) && l.id !== 'en'); if (guess) target.value = guess.id;
    const size = segmented({ value: 'm', options: [{ value: 's', label: 'Short (2 × 3)' }, { value: 'm', label: 'Medium (3 × 3)' }, { value: 'l', label: 'Long (4 × 4)' }] });
    const topic = h('input.ln-in', { value: topicText, maxLength: 300 });
    const notes = keep(h('textarea.ln-ta', { rows: 3, placeholder: 'Optional: paste notes or a syllabus to base it on', maxLength: 20000 }));
    modal({ title: 'Make a course with AI', icon: 'sparkles', width: 600, body: h('div.ln-set',
      h('div.ln-f', h('div.ln-flabel', 'Topic'), topic),
      h('div.ln-row', h('div.ln-f', h('div.ln-flabel', 'Learners'), lv), h('div.ln-f', h('div.ln-flabel', 'Written in'), lang), h('div.ln-f', h('div.ln-flabel', 'Language taught'), target)),
      h('div.ln-f', h('div.ln-flabel', 'Size'), size), h('div.ln-f', h('div.ln-flabel', 'Notes (optional)'), notes),
      h('p.ln-help', 'First you see the plan of units and lessons and can change it. Then AI writes the questions, and you check them in the editor.')),
    actions: [{ label: 'Cancel' }, { label: 'Plan the course', icon: 'sparkles', primary: true, onClick: () => {
      const t = topic.value.trim(); if (!t) { toast('Type a topic.'); return false; }
      st.prefs.level = lv.value; st.prefs.lang = lang.value; touchSoon();
      const [units, lessons] = { s: [2, 3], m: [3, 3], l: [4, 4] }[size.get()];
      planCourse({ topic: t, notes: notes.value.trim(), level: lv.value, lang: lang.value, target: target.value, units, lessons });
    } }] });
  }
  async function planCourse(spec) {
    const meta = { level: spec.level, lang: spec.lang, target: spec.target };
    const pr = progress({ title: 'Planning the course…', cancellable: true }); let plan = null;
    try { plan = K.readOutline(await ai.complete(K.outlinePrompt({ topic: spec.topic, course: meta, units: spec.units, lessons: spec.lessons, notes: spec.notes }), { temperature: 0.5, maxTokens: 1500, signal: pr.signal })); }
    catch (e) { pr.close(); if (!pr.cancelled) toast('AI could not plan the course: ' + (e.message || e), { kind: 'error', ms: 6000 }); return; }
    pr.close();
    if (!plan) { toast('The AI reply was not a course plan. Try again.', { kind: 'warn' }); return; }
    editPlan(plan, spec);
  }
  function editPlan(plan, spec) {
    const title = keep(h('input.ln-in', { value: plan.title || spec.topic, maxLength: 140 }));
    const box = h('div.ln-outline-ed');
    const draw = () => put(box, ...plan.units.map((u, ui) => h('div.ln-oe-u',
      h('div.ln-oe-row', h('b', { style: { minWidth: '56px' } }, `Unit ${ui + 1}`), (() => { const i = keep(h('input.ln-in', { value: u.title, maxLength: 140 })); i.oninput = () => { u.title = i.value; }; return i; })(),
        plan.units.length > 1 ? iconBtn('x', 'Remove the unit', () => { plan.units.splice(ui, 1); draw(); }, { size: 'sm' }) : null),
      ...u.lessons.map((l, li) => h('div.ln-oe-row', { style: { paddingLeft: '22px' } }, h('span.ln-muted', { style: { minWidth: '34px' } }, `${ui + 1}.${li + 1}`),
        (() => { const i = keep(h('input.ln-in', { value: l.title, title: l.focus || '', maxLength: 140 })); i.oninput = () => { l.title = i.value; }; return i; })(),
        u.lessons.length > 1 ? iconBtn('x', 'Remove the lesson', () => { u.lessons.splice(li, 1); draw(); }, { size: 'sm' }) : null)),
      h('button.ln-addrow', { type: 'button', style: { marginLeft: '22px' }, onclick: () => { u.lessons.push({ title: 'New lesson', focus: '' }); draw(); } }, icon('plus', 13), 'Add a lesson'))),
    h('button.ln-addrow', { type: 'button', onclick: () => { plan.units.push({ title: 'New unit', lessons: [{ title: 'New lesson', focus: '' }] }); draw(); } }, icon('plus', 13), 'Add a unit'));
    draw();
    const per = select({ value: '6', options: ['4', '6', '8', '10'].map((v) => ({ value: v, label: `${v} questions a lesson` })) });
    modal({ title: 'The course plan', icon: 'list-tree', width: 640, body: h('div.ln-set', h('div.ln-f', h('div.ln-flabel', 'Course title'), title), box, h('div.ln-row', per, h('span.ln-help', 'Change any title, add or remove lessons, then let AI write the questions.'))),
      actions: [{ label: 'Try another plan', onClick: () => planCourse(spec) }, { label: 'Write the questions', icon: 'sparkles', primary: true, onClick: () => { plan.title = title.value.trim() || plan.title || spec.topic; writeCourse(plan, spec, +per.value); } }] });
  }
  async function writeCourse(plan, spec, per) {
    const c = M.newCourse(plan.title, { subject: plan.subject, level: spec.level, lang: spec.lang, target: spec.target });
    c.desc = plan.desc || ''; c.units = plan.units.filter((u) => u.lessons.length).map((u) => ({ ...M.newUnit(u.title.trim() || 'Unit'), lessons: u.lessons.map((l) => ({ ...M.newLesson(l.title.trim() || 'Lesson'), focus: l.focus })) }));
    const all = M.allLessons(c); const pr = progress({ title: 'Writing the questions…', cancellable: true }); let made = 0, failed = 0;
    const one = async ({ unit, lesson }) => {
      if (pr.cancelled) return;
      try {
        const qs = K.readQuestions(await ai.complete(K.questionsPrompt({ topic: `${c.title}. Unit: ${unit.title}. Lesson: ${lesson.title}${lesson.focus ? ` (${lesson.focus})` : ''}`, notes: spec.notes, count: per, types: K.typesFor(c.subject), course: c }), { temperature: 0.6, maxTokens: 3000, signal: pr.signal }));
        lesson.questions = qs; if (!qs.length) failed++;
      } catch (e) { if (!pr.cancelled) { failed++; console.warn('learn: lesson questions', e); } }
      made++; pr.set(made / all.length, `Lesson ${made} of ${all.length}: ${lesson.title}`);
    };
    const parallel = ai.resolve?.('chat')?.provider && !['local', 'ollama', 'lmstudio'].includes(ai.resolve('chat').provider) ? 3 : 1;
    pr.set(0, `Lesson 1 of ${all.length}: ${all[0]?.lesson.title || ''}`);
    for (let i = 0; i < all.length; i += parallel) { if (pr.cancelled) break; await Promise.all(all.slice(i, i + parallel).map(one)); }
    pr.close();
    for (const { lesson } of all) delete lesson.focus;
    const n = M.courseStats(c).questions;
    if (!n) { toast('AI did not write any questions Enterprise could use. Try again, or start from scratch.', { kind: 'warn', ms: 7000 }); return; }
    addCourse(c, { edit: true });
    toast(`“${c.title}” has ${plural(n, 'question')}${failed ? ` (${plural(failed, 'lesson')} still empty)` : ''}. Each one is marked until you check it and click “Looks right”.`, { kind: 'ok', ms: 8000 });
    learn.signal?.('learn.ai-course');
  }

  /** Notes or a word list → questions (no AI needed). lesson: add to it; null: make a new course. */
  function notesMaker(lesson) {
    const c = lesson ? course : null;
    const ta = keep(h('textarea.ln-ta', { rows: 9, placeholder: 'Paste notes, or a word list with one pair a line:\n\nhola - hello\ngracias - thank you\n\nQ: and A: lines become questions too.', maxLength: 60000 }));
    const info = h('div.ln-help'); const opts = h('div.ln-set'); let mode = 'notes', pairs = [];
    const kinds = chipSet(K.PAIR_KINDS.map((k) => k.id), c?.subject === 'language' || c?.target ? ['choice', 'match', 'type', 'listen'] : ['choice', 'match', 'type'], (id) => K.PAIR_KINDS.find((k) => k.id === id).label);
    const askIn = keep(h('input.ln-in', { placeholder: 'Question wording (optional), like “What does {} mean?”', maxLength: 200 }));
    const count = select({ value: '12', options: ['6', '10', '12', '15', '20', '30'].map((v) => ({ value: v, label: `About ${v} questions` })) });
    const title = keep(h('input.ln-in', { placeholder: 'Course title', maxLength: 140 }));
    const update = () => {
      const t = ta.value; pairs = K.readPairs(t); const lines = t.split(/\r?\n/).filter((l) => l.trim()).length;
      mode = pairs.length >= 3 && pairs.length >= lines * 0.6 ? 'pairs' : 'notes';
      info.textContent = !t.trim() ? '' : mode === 'pairs' ? `Found ${plural(pairs.length, 'pair')}: “${pairs[0].a}” → “${pairs[0].b}”…` : `Notes with ${plural(K.sentencesOf(t).length, 'sentence')}. Key words become blanks and questions.`;
      put(opts, mode === 'pairs' ? [h('div.ln-f', h('div.ln-flabel', 'Kinds of question'), kinds), askIn] : count, !lesson ? h('div.ln-f', h('div.ln-flabel', 'Course title'), title) : null);
    };
    ta.addEventListener('input', debounce(update, 200)); update();
    const fileBtn = button({ label: 'Open a text file', icon: 'folder-open', size: 'sm', variant: 'ghost', onClick: async () => { const [f] = await pickFiles({ accept: '.txt,.md,.csv,.tsv' }); if (!f) return; ta.value = String(await readFile(f, 'text')).slice(0, 60000); update(); } });
    const make = (useAI) => {
      const t = ta.value.trim(); if (!t) { toast('Paste some notes or a word list first.'); return false; }
      if (useAI) { const spec = { topic: lesson?.title || title.value.trim() || 'these notes', notes: t, count: Math.min(15, +count.value || 10), types: K.typesFor(c?.subject), course: c || { level: st.prefs.level || 'adults', lang: st.prefs.lang || 'en' } };
        if (lesson) runAI(spec, lesson); else runAI(spec, null); return; }
      if (mode === 'pairs') {
        const ks = kinds.get(); if (!ks.length) { toast('Choose at least one kind of question.'); return false; }
        if (lesson) { const qs = K.fromPairs(pairs, { kinds: ks, ask: askIn.value.trim() }); reviewQuestions(qs, { note: 'Made from your list. Untick any you do not want.' }).then((kept) => kept?.length && addMade(kept, lesson)); return; }
        const parts = K.lessonsFromPairs(pairs, { per: 8, title: 'Words', kinds: ks, ask: askIn.value.trim() });
        const cc = M.newCourse(title.value.trim() || 'Word list', { level: st.prefs.level || 'adults' }); cc.units[0].title = 'Words';
        cc.units[0].lessons = parts.map((p) => { const l = M.newLesson(p.title); l.questions = p.questions; return l; });
        addCourse(cc, { edit: true }); toast(`Made ${plural(parts.length, 'lesson')} from ${plural(pairs.length, 'pair')}.`, { kind: 'ok' }); return;
      }
      const qs = K.fromNotes(t, { count: +count.value });
      if (!qs.length) { toast('Enterprise could not find enough to ask about. Try longer notes, or Q: and A: lines.', { kind: 'warn', ms: 6000 }); return false; }
      reviewQuestions(qs, { note: 'Made from your notes on this computer. Untick any that do not read well.' }).then((kept) => kept?.length && addMade(kept, lesson, { courseTitle: title.value.trim() || 'My notes', lessonTitle: 'From my notes' }));
    };
    modal({ title: lesson ? 'Make questions from notes or a word list' : 'A course from notes or a word list', icon: 'list-checks', width: 640,
      body: h('div.ln-set', ta, h('div.ln-row', fileBtn, info), opts),
      actions: [ai.hasAny('chat') ? { label: 'Ask AI instead', icon: 'sparkles', onClick: () => make(true) } : null, { label: 'Cancel' }, { label: 'Make the questions', icon: 'wand-sparkles', primary: true, onClick: () => make(false) }].filter(Boolean) });
  }

  /** Math practice questions (exact, made on this computer). */
  function mathMaker(lesson) {
    const set = select({ value: 'times', options: K.MATH_SETS.map((m) => ({ value: m.id, label: m.label })) });
    const tables = chipSet([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [2, 3, 4, 5, 10], String);
    const max = select({ value: '20', options: ['10', '20', '50', '100', '1000'].map((v) => ({ value: v, label: `Numbers up to ${v}` })) });
    const count = select({ value: '10', options: ['5', '10', '15', '20', '30'].map((v) => ({ value: v, label: `${v} questions` })) });
    const style = segmented({ value: 'mixed', options: [{ value: 'type', label: 'Type the answer' }, { value: 'choice', label: 'Choose' }, { value: 'mixed', label: 'A mix' }] });
    const desc = h('div.ln-help'); const sample = h('div.ln-help'); const tWrap = h('div.ln-f', h('div.ln-flabel', 'Tables'), tables); const mWrap = h('div', max);
    const spec = () => ({ count: +count.value, max: +max.value, tables: tables.get().length ? tables.get() : [2, 5, 10], style: style.get() });
    const upd = () => {
      const m = K.MATH_SETS.find((x) => x.id === set.value); desc.textContent = m?.desc || '';
      tWrap.hidden = !['times', 'divide', 'mixed'].includes(set.value); mWrap.hidden = ['times', 'divide', 'fractions', 'time'].includes(set.value);
      try { const qs = K.mathSet(set.value, { ...spec(), count: 3, rand: rng(42) }); sample.textContent = 'For example: ' + qs.map((q) => q.prompt || q.text || '').filter(Boolean).join(' · '); } catch { sample.textContent = ''; }
    };
    set.addEventListener('change', upd); tables.addEventListener('click', upd); max.addEventListener('change', upd); upd();
    modal({ title: lesson ? 'Add math practice' : 'Math practice', icon: 'calculator', width: 560, body: h('div.ln-set', set, desc, tWrap, mWrap, h('div.ln-row', count, style), sample),
      actions: [{ label: 'Cancel' }, { label: lesson ? 'Add the questions' : 'Make the course', icon: 'wand-sparkles', primary: true, onClick: () => {
        const qs = K.mathSet(set.value, spec()).map((q) => { delete q.made; return q; }); if (!qs.length) { toast('No questions came out. Try other settings.'); return false; }
        const label = K.MATH_SETS.find((x) => x.id === set.value)?.label || 'Math';
        addMade(qs, lesson, { courseTitle: 'Math practice', lessonTitle: label, subject: 'math' });
      } }] });
  }

  /* ============================== Files, sharing, classes ============================== */
  const X = () => import('./export.js');
  const exportMenu = (c) => [
    { header: 'For learners' },
    { label: 'Web page that works offline…', icon: 'globe', onClick: () => doExport('html', c) },
    { label: 'Package for a learning platform (SCORM)…', icon: 'package', onClick: () => doExport('scorm', c) },
    { label: 'Printable worksheets (PDF)…', icon: 'printer', onClick: () => worksheet(c) },
    { header: 'For teachers' },
    { label: 'Enterprise course file (.elearn)', icon: 'file-down', onClick: () => doExport('elearn', c) },
    { label: 'Questions for other quiz tools', icon: 'file-text', submenu: [
      { label: 'GIFT text (.gift)', onClick: () => doExport('gift', c) },
      { label: 'QTI 1.2 package (.zip)', onClick: () => doExport('qti', c) },
      { label: 'Spreadsheet (.csv)', onClick: () => doExport('csv', c) }] },
    { label: 'Make slides in Presents', icon: 'presentation', onClick: () => toSlides(c) }];
  async function doExport(kind, c) {
    try { const mod = await X(); await mod.exportCourse(kind, c, { project, platform }); learn.signal?.('learn.export'); }
    catch (e) { toast('Could not export: ' + (e.message || e), { kind: 'error', ms: 6000 }); }
  }
  async function worksheet(c, lesson) { try { const mod = await X(); await mod.worksheetDialog(c, { project, platform, lesson }); } catch (e) { toast('Could not make the worksheet: ' + (e.message || e), { kind: 'error' }); } }
  function toSlides(c) {
    const slides = [{ title: c.title, notes: c.desc || '' }];
    for (const { lesson } of M.allLessons(c)) {
      if (!lesson.questions.length) continue;
      slides.push({ title: lesson.title, layout: 'section' });
      for (const q of lesson.questions.slice(0, 40)) {
        const lines = questionText(q, { answers: false }).split('\n');
        const title = (q.type === 'blanks' ? lines[1] : q.prompt || lines[0].replace(/^\[[^\]]*\]\s*/, '')).trim().slice(0, 180) || TYPES[q.type].label;
        const bullets = lines.slice(1).map((x) => x.trim()).filter((x) => x && x !== title).slice(0, 8);
        slides.push({ title, bullets: bullets.length ? bullets : undefined, layout: bullets.length ? 'content' : 'section', notes: `Answer: ${expectedText(q)}${q.explain ? `\n${q.explain}` : ''}` });
      }
      if (slides.length > 160) break;
    }
    shell.send('presents', { kind: 'outline', title: c.title, slides });
  }
  async function liveClass(c, lesson) {
    if (!c) return; const withQ = M.allLessons(c).filter((x) => x.lesson.questions.length); if (!withQ.length) { toast('Add some questions first.'); return; }
    try { const mod = await import('./classroom.js'); await warm(c); mod.openClass({ host: el, course: c, lesson: lesson || null, project, platform, media,
      onResults: (run) => { (st.results ||= []).push(run); touch(); if (view === 'results' && course === c) renderResults(); },
      showResults: () => openCourse(c.id, 'results') }); }
    catch (e) { toast('Could not start the class: ' + (e.message || e), { kind: 'error', ms: 6000 }); }
  }
  async function importFile(list) {
    const files = list || (await pickFiles({ accept: FILE_ACCEPT, multiple: true })); if (!files?.length) return false;
    let opened = 0;
    for (const f of files) {
      try {
        const mod = await X(); const out = await mod.importAny(f, { project });
        if (out?.kind === 'course') { const have = findCourse(out.course.id); if (have) await sameCourse(have, out.course, files.length === 1); else addCourse(out.course, { open: files.length === 1 }); opened++; }
        else if (out?.kind === 'results') { for (const r of out.list) addResults(r, false); toast(`Added results from ${f.name}.`, { kind: 'ok' }); opened++; }
        else if (out?.kind === 'text') { notesMakerWith(out.text, out.name); opened++; }
      } catch (e) { toast(`${f.name}: ${e.message || e}`, { kind: 'error', ms: 6000 }); }
    }
    if (opened > 1) { toast(`Opened ${plural(opened, 'file')}.`, { kind: 'ok' }); refresh(); }
    return opened > 0;
  }
  /** A course file for a course that is already here: replace it (progress and results stay, they are kept by id) or keep both. */
  function sameCourse(have, incoming, open) {
    return new Promise((done) => modal({ title: `“${have.title}” is already here`, icon: 'graduation-cap', width: 520,
      body: h('p', 'This file holds a version of a course you already have. Replace yours with it (progress and class results stay), or keep both.'),
      actions: [{ label: 'Keep both', onClick: () => { const cp = M.cloneCourse(incoming); cp.title = `${incoming.title} (copy)`.slice(0, 140); addCourse(cp, { open }); } },
        { label: 'Replace mine', primary: true, onClick: () => { const i = st.courses.indexOf(have); if (i < 0) return; st.courses[i] = incoming; if (editorFor === have) { editor = null; editorFor = null; } if (course === have) course = incoming; touch(); if (open) openCourse(incoming.id); else refresh(); } }],
      onClose: () => done() }));
  }
  function notesMakerWith(text, name) { notesMaker(null); requestAnimationFrame(() => { const ta = document.querySelector('.modal textarea.ln-ta'); if (ta) { ta.value = String(text).slice(0, 60000); ta.dispatchEvent(new Event('input')); } const t = document.querySelector('.modal input.ln-in[placeholder="Course title"]'); if (t && name) t.value = name; }); }
  async function importResults() {
    const files = await pickFiles({ accept: '.json,.elresult', multiple: true }); if (!files?.length) return;
    const mod = await X(); let n = 0;
    for (const f of files) { try { const out = await mod.importAny(f, { project }); if (out?.kind === 'results') { for (const r of out.list) addResults(r, false); n++; } else toast(`${f.name} is not a results file.`, { kind: 'warn' }); } catch (e) { toast(`${f.name}: ${e.message || e}`, { kind: 'error' }); } }
    if (n) { touch(); toast(`Added ${plural(n, 'results file')}.`, { kind: 'ok' }); refresh(); }
  }
  /** One learner's results from a file → the run for that lesson and day (made if needed). */
  function addResults(r, announce = true) {
    st.results ||= []; const c = findCourse(r.courseId);
    if (!c) { toast(`These results are for “${r.courseTitle || 'a course'}”, which is not on this computer. Open the course file first.`, { kind: 'warn', ms: 7000 }); return; }
    const day = new Date(r.when).toDateString();
    let run = st.results.find((x) => x.kind === 'file' && x.courseId === c.id && x.lessonId === r.lessonId && new Date(x.when).toDateString() === day);
    if (!run) { run = { id: 'res' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: 'file', courseId: c.id, lessonId: r.lessonId, title: r.lessonTitle || '', when: r.when, students: [] }; st.results.push(run); }
    const i = run.students.findIndex((s) => s.name === r.student.name && s.when === r.student.when); if (i >= 0) run.students[i] = r.student; else run.students.push(r.student);
    touch(); if (announce) toast(`Added ${r.student.name}’s results.`, { kind: 'ok' });
    if (course === c && view === 'results') renderResults();
  }

  /* ============================== AI assistant tools ============================== */
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.title || a.topic || (Array.isArray(a.questions) ? plural(a.questions.length, 'question') : '') });
  const qSchema = { type: 'array', description: 'Questions in the short form described in the guide', items: { type: 'object' } };
  const needCourse = () => { if (!course) throw new Error('No course is open. Open one, or make one with learn_new_course.'); return course; };
  const lessonFor = (id) => { const c = needCourse(); const f = id ? M.lessonById(c, id) : null; const l = f?.lesson || (editorFor === c ? editor?.lesson : null) || M.allLessons(c)[0]?.lesson; if (!l) throw new Error('The course has no lessons.'); return l; };
  const outline = (c) => c.units.map((u) => `Unit “${u.title}” (${u.id})\n${u.lessons.map((l) => `  - Lesson “${l.title}” (${l.id}): ${plural(l.questions.length, 'question')}${l.settings?.mode === 'test' ? ', a test' : ''}`).join('\n')}`).join('\n');
  const aiTools = [
    T('learn_read', 'Read the course', 'Read the open course: its units and lessons with ids, or one lesson with its questions (ids, types, answers).', { lessonId: { type: 'string', description: 'A lesson id; leave out for the outline' } }, (a) => {
      const c = needCourse(); if (a.lessonId) { const l = lessonFor(a.lessonId); return `${K.lessonSummary(l, { answers: true, max: 60 })}\n\nQuestion ids: ${l.questions.map((q, i) => `${i + 1}=${q.id}`).join(', ')}`; }
      return `Course “${c.title}” (${c.id}), ${M.subjectOf(c.subject).label}, for ${M.LEVELS.find((l) => l.id === c.level)?.label || c.level}${c.target ? `, teaches ${K.langName(c.target)}` : ''}.\n${outline(c)}`;
    }, [], false),
    T('learn_new_course', 'Make a course', 'Make a new course and open it in the editor. Every question is marked for the person to check.', {
      title: { type: 'string' }, desc: { type: 'string' }, subject: { type: 'string', enum: M.SUBJECTS.map((s) => s.id) }, level: { type: 'string', enum: M.LEVELS.map((l) => l.id) },
      lang: { type: 'string', description: 'Language the course is written in (code like en)' }, target: { type: 'string', description: 'Language the course teaches, if any (code like es)' },
      units: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, lessons: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, questions: qSchema } } } } } },
    }, (a) => {
      const c = M.newCourse(a.title || 'New course', { subject: a.subject, level: a.level || 'adults', lang: a.lang || 'en', target: a.target || '' }); c.desc = String(a.desc || '').slice(0, 400);
      const units = (Array.isArray(a.units) ? a.units : []).slice(0, 20).map((u) => ({ ...M.newUnit(String(u?.title || 'Unit').slice(0, 140)), lessons: (Array.isArray(u?.lessons) ? u.lessons : []).slice(0, 30).map((l) => { const L = M.newLesson(String(l?.title || 'Lesson').slice(0, 140)); L.questions = K.readQuestions(Array.isArray(l?.questions) ? l.questions : []); return L; }) }));
      if (units.length) c.units = units.map((u) => (u.lessons.length ? u : { ...u, lessons: [M.newLesson('Lesson 1')] }));
      addCourse(c, { edit: true }); return `Made “${c.title}” with ${plural(M.courseStats(c).lessons, 'lesson')} and ${plural(M.courseStats(c).questions, 'question')}; it is open in the editor.\n${outline(c)}`;
    }, ['title']),
    T('learn_add_questions', 'Add questions', 'Add questions to a lesson of the open course (the lesson open in the editor if no id). They are marked for the person to check.', { lessonId: { type: 'string' }, questions: qSchema }, async (a) => {
      const l = lessonFor(a.lessonId); const qs = K.readQuestions(Array.isArray(a.questions) ? a.questions : []); if (!qs.length) return 'None of those questions could be used. Check the short form in the guide.';
      if (view !== 'edit' || editorFor !== course) await showEdit(l.id); editor.addQuestions(qs, l); return `Added ${plural(qs.length, 'question')} to “${l.title}”.`;
    }, ['questions']),
    T('learn_add_lesson', 'Add a lesson', 'Add a lesson (optionally with questions) to a unit of the open course.', { unitId: { type: 'string' }, title: { type: 'string' }, test: { type: 'boolean', description: 'Make it a test (score at the end)' }, questions: qSchema }, async (a) => {
      const c = needCourse(); const u = c.units.find((x) => x.id === a.unitId) || c.units[c.units.length - 1];
      const l = M.newLesson(String(a.title || 'New lesson').slice(0, 140), a.test ? { mode: 'test' } : undefined); l.questions = K.readQuestions(Array.isArray(a.questions) ? a.questions : []);
      if (editorFor === c && editor) editor.edit('Add a lesson', () => u.lessons.push(l)); else { u.lessons.push(l); touch(); }
      await showEdit(l.id); return `Added “${l.title}” (${l.id}) with ${plural(l.questions.length, 'question')}.`;
    }, ['title']),
    T('learn_change_question', 'Change a question', 'Replace a question of the open course with a new version (same place, same id).', { questionId: { type: 'string' }, question: { type: 'object', description: 'The new question in the short form' } }, async (a) => {
      const c = needCourse(); const f = M.questionById(c, a.questionId); if (!f) throw new Error('No question with that id.');
      const [nq] = K.readQuestions([a.question || {}]); if (!nq) return 'That question could not be used. Check the short form.';
      nq.id = f.q.id; if (view !== 'edit' || editorFor !== c) await showEdit(f.lesson.id, nq.id);
      editor.edit('Change the question', () => { const i = f.lesson.questions.indexOf(f.q); f.lesson.questions[i] = nq; }); editor.open(f.lesson.id, nq.id); return 'Changed it.';
    }, ['questionId', 'question']),
    T('learn_delete_question', 'Delete a question', 'Delete a question of the open course.', { questionId: { type: 'string' } }, async (a) => {
      const c = needCourse(); const f = M.questionById(c, a.questionId); if (!f) throw new Error('No question with that id.');
      if (view !== 'edit' || editorFor !== c) await showEdit(f.lesson.id);
      editor.edit('Delete the question', () => f.lesson.questions.splice(f.lesson.questions.indexOf(f.q), 1)); return 'Deleted it. The person can undo with Ctrl+Z.';
    }, ['questionId']),
    T('learn_start', 'Start a lesson', 'Start a lesson of the open course for the learner: practice, test or flashcards.', { lessonId: { type: 'string' }, mode: { type: 'string', enum: ['practice', 'test', 'cards'] } }, (a) => {
      const l = lessonFor(a.lessonId); play(l, { mode: a.mode || undefined, kind: a.mode === 'cards' ? 'cards' : 'lesson' }); return `Started “${l.title}”.`;
    }, [], false),
    T('learn_progress', 'Read progress', 'How the current learner is doing: XP, streak, daily goal, and each course’s progress and reviews due.', {}, () => {
      const r = rec(); return [`Learner ${me().name}: ${r.xp} XP, ${P.streakNow(r)}-day streak (best ${r.streak?.best || 0}), today ${P.todayXP(r)} of ${r.goal} XP.`,
        ...st.courses.map((c) => { const pr = P.courseProgress(c, r); return `- “${c.title}” (${c.id}): ${pr.done}/${pr.total} lessons, ${pr.stars}/${pr.maxStars} stars, ${pr.due} to review.`; })].join('\n');
    }, [], false),
  ];
  const aiGuide = `You can read and build courses in Enterprise Learn with tools. A course has units, units have lessons, lessons have questions. Call learn_read first to get ids. Write questions in this short form (one JSON object each):
choice {"type":"choice","prompt":"…","answer":"right","wrong":["…","…","…"],"explain":"…"}; multi {"type":"multi","prompt":"…","answers":["…","…"],"wrong":["…"]}; truefalse {"type":"truefalse","prompt":"statement","answer":true}; match {"type":"match","prompt":"Match …","pairs":[["left","right"],…]}; type {"type":"type","prompt":"…","answers":["accepted","another way"]}; blanks {"type":"blanks","text":"The [missing] word in brackets."}; order {"type":"order","prompt":"Put … in order","items":["first","second","third"]}; words {"type":"words","prompt":"Translate: …","answer":"whole sentence","extra":["wrong word"]}; number {"type":"number","prompt":"…","answer":42,"unit":"","tolerance":0}; sort {"type":"sort","prompt":"Sort …","groups":{"A":["…"],"B":["…"]}}; flashcard {"type":"flashcard","front":"…","back":"…"}; open {"type":"open","prompt":"…","sample":"model answer"}.
Add "explain" and "hint" where useful. Questions you add are marked for the person to check; they stay responsible for the course, so draft and suggest rather than rewrite their work unasked.`;

  /* ============================== Boot ============================== */
  function boot() {
    st = project.data('learn', blank);
    if (!Array.isArray(st.courses)) st.courses = []; if (!st.progress || typeof st.progress !== 'object') st.progress = P.newProgress();
    st.progress.learners ||= []; st.progress.by ||= {}; if (!Array.isArray(st.results)) st.results = []; st.prefs ||= {};
    closePlayer(false); editor = null; editorFor = null; course = null;
    const c = st.active && findCourse(st.active); if (c) openCourse(c.id); else renderHome();
  }
  boot();

  return {
    el,
    onShow: () => { if (!player) refresh(); },
    onProject: () => boot(),
    undo: () => (view === 'edit' && editor && !player ? editor.undo() : false),
    redo: () => (view === 'edit' && editor && !player ? editor.redo() : false),
    acceptFiles: async (files) => { const f = files.filter((x) => /\.(elearn|json|csv|tsv|txt|gift|md|elresult)$/i.test(x.name)); return f.length ? importFile(f) : false; },
    receive: async (p) => {
      if (p.kind === 'new') { goHome(); return; }
      if ((p.kind === 'describe' || p.kind === 'goal') && p.text) { goHome(); aiCourse(p.text); return; }
      if (p.kind === 'template' && p.template) { addSample(p.template); return; }
      if (p.kind === 'file' && p.file) { importFile([p.file]); return; }
      if ((p.kind === 'markdown' || p.kind === 'text') && (p.markdown || p.text)) { goHome(); notesMakerWith(p.markdown || p.text, p.title || p.name || ''); return; }
      if (p.kind === 'table' && Array.isArray(p.rows)) { goHome(); notesMakerWith(p.rows.filter((r) => r?.[0] != null && r?.[1] != null).map((r) => `${r[0]}\t${r[1]}`).join('\n'), p.name || ''); return; }
      if (p.kind === 'image') toast('Add pictures to questions in the editor: open a question and click “Add a picture”.');
    },
    sendTargets: () => (course && M.courseStats(course).questions ? [
      { app: 'presents', label: 'Make slides from this course', run: () => toSlides(course) },
      { app: 'writings', label: 'Put the questions in a document', run: () => shell.send('writings', { kind: 'markdown', title: course.title, markdown: `# ${course.title}\n\n${M.allLessons(course).filter((x) => x.lesson.questions.length).map(({ lesson }) => `## ${lesson.title}\n\n${lesson.questions.map((q, i) => `${i + 1}. ${questionText(q, { answers: false }).replace(/\n/g, '\n   ')}`).join('\n')}`).join('\n\n')}` }) },
    ] : []),
    menus: () => [
      { label: 'File', items: [
        { label: 'New course…', icon: 'plus', onClick: () => newBlankCourse() },
        { label: 'New course with AI…', icon: 'sparkles', onClick: () => aiCourse('') },
        { label: 'New course from notes or a word list…', icon: 'list-checks', onClick: () => notesMaker(null) },
        { label: 'New math practice…', icon: 'calculator', onClick: () => mathMaker(null) }, '-',
        { label: 'Open a file…', icon: 'folder-open', onClick: () => importFile() },
        { label: 'All courses', icon: 'layout-grid', onClick: () => goHome() }, '-',
        { label: 'Share or export', icon: 'share-2', disabled: !course, submenu: () => (course ? exportMenu(course) : []) },
        { label: 'Print worksheets…', icon: 'printer', disabled: !course, onClick: () => worksheet(course) }, '-',
        { label: 'Delete this course…', icon: 'trash-2', danger: true, disabled: !course, onClick: () => deleteCourse(course) }] },
      { label: 'Edit', items: [
        { label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: view !== 'edit' || !editor?.hist.canUndo, onClick: () => editor?.undo() },
        { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', disabled: view !== 'edit' || !editor?.hist.canRedo, onClick: () => editor?.redo() }, '-',
        { label: 'Edit the course', icon: 'pencil', disabled: !course, onClick: () => showEdit() },
        { label: 'Make questions with AI…', icon: 'sparkles', disabled: !course, onClick: async () => { await showEdit(); if (editor?.lesson) aiQuestions(editor.lesson); } },
        { label: 'Make questions from notes…', icon: 'list-checks', disabled: !course, onClick: async () => { await showEdit(); if (editor?.lesson) notesMaker(editor.lesson); } },
        { label: 'Add math practice…', icon: 'calculator', disabled: !course, onClick: async () => { await showEdit(); if (editor?.lesson) mathMaker(editor.lesson); } }] },
      { label: 'Learn', items: [
        { label: 'Continue', icon: 'play', disabled: !course || !P.continueLesson(course, rec()), onClick: () => play(P.continueLesson(course, rec()).lesson) },
        { label: 'Review', icon: 'rotate-ccw', disabled: !course, onClick: () => review(course) },
        { label: 'Flashcards', icon: 'layers', disabled: !course, onClick: () => flashcards(course) },
        { label: 'Quick test', icon: 'timer', disabled: !course, onClick: () => quickTest(course) }, '-',
        { label: 'Who is learning', icon: 'user', submenu: () => learnerMenu() }] },
      { label: 'Teach', items: [
        { label: 'Run a live class…', icon: 'radio', disabled: !course, onClick: () => liveClass(course) },
        { label: 'Results', icon: 'chart-column', disabled: !course, onClick: () => setView('results') },
        { label: 'Add results files…', icon: 'upload', onClick: () => importResults() }] }],
    commands: [
      { id: 'learn.new', title: 'New course in Learn', icon: 'graduation-cap', keywords: ['learn', 'course', 'lesson', 'quiz', 'flashcards', 'study', 'teach', 'classroom', 'language learning', 'vocabulary', 'test', 'exam', 'duolingo', 'quizlet', 'kahoot', 'anki', 'memrise', 'google forms quiz'], run: () => { shell.open?.('learn'); newBlankCourse(); } },
      { id: 'learn.ai', title: 'Make a course with AI', icon: 'sparkles', takesText: true, keywords: ['ai quiz', 'quiz generator', 'make questions', 'lesson plan', 'study guide'], run: (a) => { shell.open?.('learn'); aiCourse(a?.text || ''); } },
      { id: 'learn.review', title: 'Review what is due', icon: 'rotate-ccw', keywords: ['spaced repetition', 'practice', 'revise'], run: () => { shell.open?.('learn'); const c = course || st.courses.find((x) => P.dueQuestions(x, rec()).length) || st.courses[0]; if (c) review(c); else toast('Make or open a course first.'); } },
      { id: 'learn.class', title: 'Run a live class', icon: 'radio', keywords: ['classroom', 'students', 'live quiz', 'game pin', 'kahoot', 'socrative', 'mentimeter'], run: () => liveClass(course), when: () => !!course },
      { id: 'learn.export', title: 'Share the course as a web page', icon: 'globe', keywords: ['export', 'scorm', 'moodle', 'canvas', 'blackboard', 'lms', 'html', 'gift', 'qti'], run: () => doExport('html', course), when: () => !!course },
      { id: 'learn.worksheet', title: 'Print worksheets', icon: 'printer', keywords: ['worksheet', 'pdf', 'answer key', 'print quiz'], run: () => worksheet(course), when: () => !!course },
    ],
    aiPlaceholder: 'Ask AI to make a course, add questions or explain an answer…',
    aiSuggestions: ['Make a short course about the water cycle for children', 'Add 5 harder questions to this lesson', 'Check this lesson for mistakes', 'How am I doing?'],
    aiGuide,
    getContext: () => {
      if (!course) { const r = rec(); return `Enterprise Learn home. Courses: ${st.courses.map((c) => `“${c.title}” (${c.id})`).join(', ') || 'none yet'}. Learner ${me().name}: ${r.xp} XP, ${P.streakNow(r)}-day streak.`; }
      const l = view === 'edit' && editor?.lesson;
      return `Open course “${course.title}” (${course.id}), view: ${view}.\n${outline(course)}${l ? `\n\nOpen in the editor: ${K.lessonSummary(l, { answers: true, max: 25 })}` : ''}`;
    },
    aiTools: () => aiTools,
  };
}
