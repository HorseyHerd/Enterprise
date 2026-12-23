// Enterprise Learn: running a live class from the teacher's computer. Learners join from their own phones, tablets or
// computers on the same network; the built-in service serves them the lesson and checks every answer
// (server/classroom.js). Here the teacher sets the class up, sees who has joined and how they are doing, leads the
// questions when the class plays together, and gets everyone's answers in Results at the end.
import { h, blobToDataURL } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, segmented, select, toggle, toast, confirmDialog } from '../../core/ui.js';
import { qrSVG } from '../../core/qr.js';
import { TYPES, questionText, expectedText, playable } from './quiz.js';
import * as M from './model.js';

const SKIP = new Set(['flashcard', 'speak']); // learners check these themselves, so they are left out of a class
export const classUsable = (q) => !!TYPES[q.type] && !SKIP.has(q.type) && playable(q);
const MAX_Q = 300, POLL_MS = 1000;
const AVATAR = ['#6366f1', '#0ea5e9', '#14b8a6', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#22c55e', '#f97316', '#64748b'];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const put = (box, ...kids) => { box.replaceChildren(...kids.flat(9).filter((k) => k != null && k !== false)); return box; };
const refsOf = (q) => [['image', q], ['audio', q], ['backImage', q], ...(q.choices || []).map((c) => ['image', c]), ...(q.pairs || []).map((p) => ['image', p])].filter(([k, o]) => o[k]);
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';
const tint = (name) => { let n = 0; for (const ch of name) n = (n * 31 + ch.codePointAt(0)) >>> 0; return AVATAR[n % AVATAR.length]; };
const avatar = (name) => h('span.ln-avatar', { style: { '--c': tint(name) } }, initials(name));
/** Updates a box only when what it shows has changed, so hovering and clicking are not disturbed by the live refresh. */
const sync = (box, sig, build) => { if (box._sig === sig) return; box._sig = sig; put(box, build()); };

/** A copy of the questions to send to the class, with pictures and sounds packed for the learners' devices. */
async function pack(questions, project) {
  const qs = JSON.parse(JSON.stringify(questions)); const media = {}; const keys = new Map(); let n = 0;
  const parse = (url) => { const i = url.indexOf(','); const head = url.slice(5, i); return /;base64$/.test(head) ? { mime: head.split(';')[0], data: url.slice(i + 1) } : null; };
  for (const q of qs) {
    delete q.ai; delete q.made;
    for (const [k, o] of refsOf(q)) {
      const ref = o[k]; const src = ref.asset ? 'asset:' + ref.asset : typeof ref.src === 'string' && ref.src.startsWith('data:') ? ref.src : null;
      if (src && !keys.has(src)) {
        let m = null;
        try {
          if (ref.asset) { const b = await project.assets.blob(ref.asset); if (b) { m = parse(await blobToDataURL(b)); if (m && b.type) m.mime = b.type.split(';')[0]; } }
          else m = parse(ref.src);
        } catch { m = null; }
        keys.set(src, m ? 'm' + ++n : null); if (m) media['m' + n] = m;
      }
      const key = src ? keys.get(src) : null; if (key) o[k] = { m: key }; else delete o[k];
    }
  }
  return { qs, media };
}

/**
 * Opens the live class over the Learn app (host). course: the open course; lesson: the lesson to start with (or null);
 * media(ref) → URL for the course's pictures; onResults(run) gets everyone's answers when the class ends;
 * showResults() opens the course's Results.
 */
export function openClass({ host, course, lesson = null, project, platform, media = () => '', onResults, showResults }) {
  host.querySelector(':scope > .ln-class')?.remove();
  const top = h('div.ln-class-top'); const body = h('div.ln-class-body');
  const root = h('div.ln-class', { role: 'dialog', 'aria-label': 'Live class' }, top, body); host.append(root);
  const lessons = M.allLessons(course).filter((x) => x.lesson.questions.some(classUsable));
  let mode = 'self', cls = null, last = null, timer = null, polling = false, phaseKey = '', ending = false;
  const views = {}; // live parts of the current screen

  /* ---------------- before the class ---------------- */
  function setup() {
    put(top, icon('radio', 18), h('b', 'Live class'), h('span.ln-muted.ln-class-sub', course.title), h('span.ln-grow'), button({ label: 'Close', icon: 'x', size: 'sm', onClick: () => close() }));
    if (!platform.service) return put(body, h('div.ln-class-setup', h('h2', 'Live classes need the desktop app'), h('p', 'A live class opens a small web server on your network so learners can join from their own devices. Open this course in the Enterprise desktop app to run one.')));
    if (!lessons.length) return put(body, h('div.ln-class-setup', h('h2', 'Nothing to play yet'), h('p', 'Add some questions first. Flashcards and speaking practice are left out of live classes, because learners check those themselves.')));
    let pick = lesson && lessons.some((x) => x.lesson.id === lesson.id) ? lesson.id : lessons[0].lesson.id;
    const allQ = lessons.flatMap((x) => x.lesson.questions.filter(classUsable));
    const options = lessons.map((x) => ({ value: x.lesson.id, label: `${x.lesson.title || 'Lesson'} · ${plural(x.lesson.questions.filter(classUsable).length, 'question')}` }));
    if (lessons.length > 1) options.push({ value: '*', label: `Every lesson · ${plural(Math.min(allQ.length, MAX_Q), 'question')}` });
    const modeText = h('p.ln-muted'); const skipNote = h('p.ln-muted');
    const explain = () => {
      modeText.textContent = mode === 'self' ? 'Each learner works through the lesson on their own device, at their own speed. You watch everyone’s progress here.'
        : 'Everyone answers the same question at the same time. You show each question, reveal the answer, and move the class on. Quick right answers earn more points.';
      const all = pick === '*' ? lessons.flatMap((x) => x.lesson.questions) : M.lessonById(course, pick)?.lesson.questions || [];
      const skipped = all.filter((q) => !classUsable(q)).length;
      skipNote.textContent = skipped ? `${plural(skipped, 'question')} will be left out: flashcards, speaking practice and unfinished questions.` : '';
    };
    explain();
    put(body, h('div.ln-class-setup',
      h('h2', 'Run a live class'),
      h('p', 'Learners join from a phone, tablet or computer on the same Wi-Fi as this computer. They don’t install anything or make an account: they open a web address and type their name.'),
      h('div.ln-class-row', h('label', 'Lesson'), select({ options, value: pick, onChange: (v) => { pick = v; explain(); } })),
      h('div.ln-class-row', h('label', 'How to play'), segmented({ options: [{ value: 'self', label: 'At their own pace', icon: 'footprints' }, { value: 'together', label: 'Together', icon: 'users' }], value: mode, onChange: (v) => { mode = v; explain(); } })),
      modeText, skipNote,
      h('p.ln-muted.ln-class-safe', icon('shield', 15), h('span', 'Enterprise opens a small web server on your network for this class only and closes it when the class ends. Learners’ devices never receive the answers: each answer is sent here to be checked.')),
      h('div', button({ label: 'Open the class', icon: 'radio', variant: 'primary', cls: 'ln-class-go', onClick: () => begin(pick) }))));
  }

  async function begin(pick) {
    const one = pick === '*' ? null : M.lessonById(course, pick)?.lesson; if (pick !== '*' && !one) return;
    const questions = (one ? one.questions : lessons.flatMap((x) => x.lesson.questions)).filter(classUsable).slice(0, MAX_Q);
    put(body, h('div.ln-class-setup', h('p.ln-muted', 'Opening the class…')));
    try {
      const { qs, media: packed } = await pack(questions, project);
      const info = await platform.api('/api/class/start', {
        course: { title: course.title, color: course.color, lang: course.lang, target: course.target },
        lesson: { id: one ? one.id : '', title: one ? one.title : 'Every lesson', settings: one ? one.settings : { shuffle: false, shuffleChoices: true }, questions: qs },
        mode, media: packed });
      const keep = new Set(info.ids || questions.map((q) => q.id));
      cls = { ...info, lessonId: one ? one.id : '', title: one ? one.title : 'Every lesson', questions: questions.filter((q) => keep.has(q.id)), url: info.urls?.[0] || null };
      phaseKey = ''; await poll(); timer = setInterval(poll, POLL_MS);
    } catch (e) { toast('Could not open the class: ' + (e.message || e), { kind: 'error', ms: 7000 }); setup(); }
  }

  /* ---------------- during the class ---------------- */
  async function poll() {
    if (!cls || polling) return; polling = true;
    try { last = await platform.api('/api/class/poll', { id: cls.id }); if (cls) render(); }
    catch (e) { if (cls && /ended/i.test(e.message || '')) { clearInterval(timer); timer = null; cls = null; ended(null); } }
    finally { polling = false; }
  }
  async function control(action, extra = {}) {
    if (!cls) return;
    try { last = await platform.api('/api/class/control', { id: cls.id, action, ...extra }); render(); }
    catch (e) { toast(e.message || String(e), { kind: 'error' }); }
  }
  const live = () => (last?.students || []).filter((s) => !s.removed);

  function render() {
    const key = last.phase === 'question' || last.phase === 'reveal' ? 'q:' + last.qid : last.phase;
    if (key !== phaseKey) { phaseKey = key; build(); }
    update();
  }
  function bar() {
    const lock = toggle({ label: 'New learners can join', value: !last.locked, onChange: (v) => control(v ? 'unlock' : 'lock') });
    const status = { lobby: 'Waiting to start', running: 'In progress', question: `Question ${last.index + 1} of ${cls.questions.length}`, reveal: `Question ${last.index + 1} of ${cls.questions.length}`, end: 'Final scores' }[last.phase] || '';
    const acts = [];
    if (last.phase === 'lobby') acts.push(button({ label: 'Start the class', icon: 'play', variant: 'primary', size: 'sm', cls: 'ln-class-start', onClick: () => start() }));
    if (last.phase === 'question') acts.push(button({ label: 'Show the answer', icon: 'eye', size: 'sm', cls: 'ln-class-reveal', onClick: () => control('reveal') }));
    if (last.phase === 'question' || last.phase === 'reveal') {
      const lastQ = last.index + 1 >= cls.questions.length;
      acts.push(button({ label: lastQ ? 'See the final scores' : 'Next question', icon: lastQ ? 'trophy' : 'arrow-right', variant: last.phase === 'reveal' ? 'primary' : '', size: 'sm', cls: 'ln-class-next', onClick: () => control('next') }));
    }
    acts.push(button({ label: last.phase === 'end' ? 'Close the class' : 'End the class', icon: 'square', size: 'sm', variant: last.phase === 'end' ? 'primary' : '', cls: 'ln-class-end', onClick: () => endClass() }));
    put(top, icon('radio', 18), h('b', 'Live class'), h('span.ln-muted.ln-class-sub', cls.title), h('span.ln-pill', status), h('span.ln-grow'), last.phase !== 'end' ? lock : null, ...acts);
  }
  function build() {
    bar();
    for (const k of Object.keys(views)) delete views[k];
    const wrap = h('div.ln-class-wrap');
    if (last.phase === 'lobby') {
      views.people = h('div.ln-students'); views.count = h('span.ln-count');
      put(wrap, joinPanel(false), h('div.ln-sech', h('h2', 'Learners'), views.count), views.people,
        h('p.ln-muted.ln-class-tip', mode === 'self' ? 'When everyone is in, press Start: each learner gets the lesson on their device.' : 'When everyone is in, press Start to show the first question.'));
    } else if (last.phase === 'running') {
      views.table = h('div.ln-tablewrap'); views.qs = h('div.ln-dist'); views.count = h('span.ln-count');
      put(wrap, joinPanel(true), h('div.ln-sech', h('h2', 'Learners'), views.count), views.table, h('div.ln-sech.ln-class-gap', h('h2', 'Questions'), h('span.ln-muted', 'right answers out of those given')), views.qs);
    } else if (last.phase === 'question' || last.phase === 'reveal') {
      const q = cls.questions.find((x) => x.id === last.qid); views.q = q;
      const img = q?.image ? media(q.image) : '';
      views.stats = h('div.ln-class-stats'); views.dist = h('div.ln-dist'); views.answer = h('div');
      put(wrap, joinPanel(true), h('div.ln-class-q',
        h('div.ln-muted', `Question ${last.index + 1} of ${cls.questions.length}`),
        h('div.ln-class-prompt', q ? promptOf(q) : ''), img ? h('img.ln-class-img', { src: img, alt: '' }) : null,
        views.stats, views.dist, views.answer));
    } else if (last.phase === 'end') {
      views.podium = h('div.ln-podium');
      put(wrap, h('div.ln-class-q', h('h2', 'Final scores'), views.podium, h('p.ln-muted', 'Learners can see their own score and place. Close the class to keep everyone’s answers in Results.')));
    }
    put(body, wrap);
  }
  const promptOf = (q) => (q.type === 'blanks' ? questionText(q, { answers: false }) : q.prompt || questionText(q, { answers: false }));

  function update() {
    const people = live(); const total = cls.questions.length;
    if (views.count) views.count.textContent = String(people.length);
    if (views.people) {
      const box = views.people; const have = (box._chips ||= new Map());
      for (const [id, c] of have) if (!people.some((s) => s.id === id)) { c.remove(); have.delete(id); }
      for (const s of people) if (!have.has(s.id)) { const c = chip(s); have.set(s.id, c); box.append(c); }
      box.querySelector('.ln-class-empty')?.remove();
      if (!people.length) box.append(h('div.ln-muted.ln-class-empty', icon('users', 18), 'Waiting for learners to join…'));
    }
    if (views.table) sync(views.table, JSON.stringify(people.map((s) => [s.id, s.answered, s.right, s.score, s.finished])) + Math.floor(Date.now() / 15000), () => people.length ? h('table.ln-table.ln-class-table',
      h('thead', h('tr', h('th', 'Learner'), h('th', 'Progress'), h('th', 'Right'), h('th', 'Score'), h('th', 'Time'), h('th', ''))),
      h('tbody', ...people.map((s) => h('tr', h('td', h('span.ln-class-who', avatar(s.name), h('span', s.name))),
        h('td', h('div.ln-prog', h('i', { style: { width: `${Math.round((100 * Math.min(s.answered, total)) / Math.max(1, total))}%` } })), h('span.ln-muted.ln-small', ` ${Math.min(s.answered, total)} of ${total}`)),
        h('td', String(s.right)), h('td', s.answered ? `${s.score}%` : '—'), h('td', s.answered ? clock(s.ms) : '—'),
        h('td', s.finished ? h('span.ln-pill.ok', icon('check', 13), 'Done') : iconBtn('log-out', `Remove ${s.name}`, () => remove(s))))))) : h('div.ln-muted.ln-class-empty', 'No learners yet.'));
    if (views.qs) sync(views.qs, JSON.stringify(last.questions), () => cls.questions.map((q, i) => {
      const r = last.questions.find((x) => x.id === q.id) || { answered: 0, right: 0, pending: 0 };
      const counted = r.answered - r.pending; const pct = counted ? Math.round((100 * r.right) / counted) : 0;
      return h('div.ln-dist-row', h('span', { title: questionText(q, { answers: false }).slice(0, 300) }, `${i + 1}. ${promptOf(q)}`), h('div.ln-dist-bar', h('i', { style: { width: `${counted ? pct : 0}%`, background: !counted ? '' : pct >= 70 ? '#16a34a' : pct >= 40 ? '#f59e0b' : '#ef4444' } })),
        h('span', counted ? `${r.right}/${counted}` : r.pending ? 'to mark' : '—'));
    }));
    if (views.stats) {
      const r = last.questions.find((x) => x.id === last.qid) || { answered: 0, right: 0 };
      put(views.stats, h('span.ln-class-big', `${r.answered}`), h('span.ln-muted', `of ${people.length} answered`), h('span.ln-grow'), last.phase === 'question' ? h('span.ln-class-clock', icon('timer', 16), clock(last.now - last.openedAt)) : null);
      const q = views.q; const reveal = last.phase === 'reveal';
      if (q) sync(views.dist, JSON.stringify(reveal ? [r.counts, 1] : 0), () => distribution(q, r, reveal));
      if (q) sync(views.answer, String(reveal), () => reveal ? h('div.ln-class-ans', h('b', 'Answer: '), expectedText(q), h('span.ln-muted', ` · ${r.right} of ${r.answered} right`)) : null);
    }
    if (views.podium) sync(views.podium, JSON.stringify(people.map((s) => [s.id, s.points])), () => {
      const board = [...people].sort((a, b) => b.points - a.points || b.score - a.score || a.ms - b.ms);
      return board.length ? board.slice(0, 10).map((s, i) => h('div.ln-pod', h('span.n', String(i + 1)), avatar(s.name), h('b', s.name), h('span.ln-muted', `${s.right} right`), h('span.ln-class-pts', `${s.points}`))) : h('p.ln-muted', 'Nobody answered.');
    });
  }
  function distribution(q, r, reveal) {
    let rows = null; const counts = r.counts || {}; const n = Math.max(1, r.answered);
    if (q.type === 'truefalse') rows = [{ k: 'true', text: 'True', right: q.answer === true }, { k: 'false', text: 'False', right: q.answer === false }];
    else if (q.type === 'choice' || q.type === 'multi') { const ans = [].concat(q.answer ?? []); rows = (q.choices || []).filter((c) => String(c.text || '').trim() || c.image).map((c, i) => ({ k: c.id, text: c.text || `Picture ${i + 1}`, right: ans.includes(c.id) })); }
    if (!rows) return h('p.ln-muted', reveal ? '' : 'Answers come in as learners send them.');
    if (!reveal) return h('div.ln-class-opts', rows.map((x) => h('div.ln-class-opt', h('span', x.text))));
    return rows.map((x) => h('div.ln-dist-row' + (x.right ? '.right' : ''), h('span', (x.right ? '✓ ' : '') + x.text), h('div.ln-dist-bar', h('i', { style: { width: `${Math.round((100 * (counts[x.k] || 0)) / n)}%` } })), h('span', String(counts[x.k] || 0))));
  }

  function joinPanel(compact) {
    if (!cls.url) return h('div.ln-join.warn', icon('triangle-alert', 26), h('div.ln-join-text', h('b', 'This computer doesn’t seem to be on a network'), h('span.ln-muted', 'Connect it to the same Wi-Fi as your learners, then end this class and open it again.'),
      h('div.ln-join-row', button({ label: 'Try it on this computer', icon: 'external-link', size: 'sm', onClick: () => platform.openExternal(cls.local) }))));
    const shown = cls.url.replace(/^http:\/\//, '').replace(/\/$/, '');
    const others = (cls.urls || []).length > 1 ? select({ options: cls.urls.map((u) => ({ value: u, label: u.replace(/^http:\/\//, '').split(':')[0] })), value: cls.url, title: 'Network address (if this computer is on more than one network)', onChange: (v) => { cls.url = v; phaseKey = ''; render(); } }) : null;
    return h('div.ln-join' + (compact ? '.compact' : ''),
      h('div.ln-qr', qrSVG(cls.url, { size: compact ? 92 : 176 })),
      h('div.ln-join-text', h('span.ln-muted', compact ? 'Late? Join here:' : 'On your phone, tablet or computer, go to'), h('div.ln-join-url', shown),
        compact ? null : h('span.ln-muted', 'or scan the code with the camera. Use the same Wi-Fi as this computer.'),
        h('div.ln-join-row', button({ label: 'Copy the link', icon: 'copy', size: 'sm', onClick: () => copy(cls.url) }), others,
          button({ label: 'Try it here', icon: 'external-link', size: 'sm', variant: 'ghost', title: 'Open the learners’ page in your browser', onClick: () => platform.openExternal(cls.local) }))));
  }
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Link copied', { kind: 'ok' }); } catch { toast(text); } };
  const chip = (s) => h('span.ln-student', avatar(s.name), h('span', s.name), iconBtn('x', `Remove ${s.name}`, () => remove(s), { size: 'sm' }));
  async function remove(s) { if (await confirmDialog({ title: `Remove ${s.name}?`, message: 'They leave the class and their answers are not kept.', okLabel: 'Remove', danger: true })) control('remove', { sid: s.id }); }
  async function start() {
    if (!live().length && !(await confirmDialog({ title: 'Nobody has joined yet', message: 'Start anyway? Learners can still join while the class runs.', okLabel: 'Start' }))) return;
    control('start');
  }

  /* ---------------- after the class ---------------- */
  async function endClass() {
    if (!cls || ending) return;
    if (last?.phase !== 'end') {
      const busy = live().filter((s) => !s.finished && s.answered).length;
      const ok = await confirmDialog({ title: 'End the class?', message: busy && cls.mode === 'self' ? `${plural(busy, 'learner')} ${busy === 1 ? 'hasn’t' : 'haven’t'} finished yet. Their answers so far are kept.` : 'Everyone’s answers so far are kept in Results.', okLabel: 'End the class' });
      if (!ok || !cls) return;
    }
    ending = true;
    if (last?.phase !== 'end') { await control('end'); await new Promise((r) => setTimeout(r, 2500)); } // learners' devices pick up the end and show their score
    clearInterval(timer); timer = null;
    let out = null; try { out = await platform.api('/api/class/stop', { id: cls.id }); } catch (e) { toast('The class ended, but its answers could not be read: ' + (e.message || e), { kind: 'error' }); }
    const c = cls; cls = null; ending = false; ended(out, c);
  }
  function ended(out, c) {
    const students = (out?.students || []).map((s) => ({ name: s.name, when: s.finished || s.last, percent: s.score, right: s.right, counted: s.answers.filter((a) => a.correct !== null).length, ms: s.ms, points: s.points, answers: s.answers }));
    const run = c && { id: 'res' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: 'class', courseId: course.id, lessonId: c.lessonId, title: c.title + (c.mode === 'together' ? ' · together' : ''), when: out?.started || Date.now(), mode: c.mode, students };
    if (run && students.length) { try { onResults?.(run); } catch (e) { console.warn(e); } }
    const avg = students.length ? Math.round(students.reduce((n, s) => n + (s.percent || 0), 0) / students.length) : 0;
    put(top, icon('radio', 18), h('b', 'Live class'), h('span.ln-muted.ln-class-sub', c?.title || ''), h('span.ln-pill', 'Ended'), h('span.ln-grow'), button({ label: 'Close', icon: 'x', size: 'sm', onClick: () => close() }));
    put(body, h('div.ln-class-setup.ln-class-done',
      h('h2', 'The class has ended'),
      students.length ? h('p', `${plural(students.length, 'learner')} answered · average score ${avg}%. Everyone’s answers are in Results, where you can also mark written answers.`) : h('p', 'Nobody answered any questions, so there are no results to keep.'),
      h('div.ln-join-row', students.length && showResults ? button({ label: 'See the results', icon: 'chart-column', variant: 'primary', onClick: () => { close(true); showResults(); } }) : null,
        button({ label: 'Run another class', icon: 'radio', onClick: () => { phaseKey = ''; setup(); } }), button({ label: 'Close', onClick: () => close() }))));
  }
  async function close(force = false) {
    if (cls && !force) { await endClass(); return; }
    clearInterval(timer); timer = null;
    if (cls) { const id = cls.id; cls = null; platform.api('/api/class/stop', { id }).catch(() => { }); }
    root.remove();
  }
  root._close = close;
  setup();
  return { close };
}
