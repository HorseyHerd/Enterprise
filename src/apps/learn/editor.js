// Enterprise Learn: the course editor. Units and lessons on the left; the open lesson's questions in the middle (one
// card open at a time, with the fields its type needs); the lesson check and the course settings on the right.
// Every change goes through one history, so Ctrl+Z works across the whole course.
import { h, clear, debounce, pickFiles } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, ask, confirmDialog, toast, segmented, toggle, select, popover, field } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { ai } from '../../ai/ai.js';
import { TYPES, TYPE_ORDER, problems, parseBlanks, tilesOf, rid, parseNumber, fmtNumber } from './quiz.js';
import * as M from './model.js';
import * as K from './make.js';

const SYMBOLS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', 'ç', 'à', 'è', 'ì', 'ò', 'ù', 'â', 'ê', 'î', 'ô', 'û', 'ä', 'ö', 'ß', 'œ', 'æ', 'ø', 'å', '¿', '¡', '«', '»', '×', '÷', '−', '±', '≤', '≥', '≠', '≈', 'π', '√', '²', '³', '°', '½', '¼', '¾', '→', '∞', '€', '£'];
const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#a855f7', '#14b8a6', '#64748b', '#c2410c', '#eab308', '#e042c4'];
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const keep = (el) => { el.addEventListener('keydown', (e) => e.stopPropagation()); return el; }; // typing stays in the box

/**
 * opts: project, course, touch() (save soon), play(lesson, {mode, single}) to try a lesson, media(ref) → URL,
 * makers: {topic(lesson), notes(lesson), math(lesson)} dialogs from the app, onCourseChanged() for the top bar.
 */
export function createEditor(opts) {
  const { project, course } = opts;
  let lesson = M.allLessons(course)[0]?.lesson || null; let openQ = null; let lastInput = null;
  const hist = new JsonHistory(() => course, (snap) => { restoreInto(course, snap); lesson = M.lessonById(course, lesson?.id)?.lesson || M.allLessons(course)[0]?.lesson || null; renderAll(); opts.touch(); opts.onCourseChanged?.(); }, { limit: 200 });
  const cp = (label, merge = false) => hist.checkpoint(label, { merge });
  const edit = (label, fn, { render = true } = {}) => { cp(label); fn(); course.updated = Date.now(); opts.touch(); if (render) renderAll(); else soon(); };
  const soon = debounce(() => { renderChecks(); renderOutline(); opts.touch(); }, 350);

  const outline = h('aside.ln-ol', { dataset: { drawer: 'left', drawerLabel: 'Lessons', drawerIcon: 'list-tree' } }); const main = h('div.ln-edm'); const side = h('aside.ln-edside', { dataset: { drawer: 'right', drawerLabel: 'Lesson tools', drawerIcon: 'sliders-horizontal' } });
  const el = h('div.ln-ed', outline, main, side);

  /* ---------------- Outline ---------------- */
  function renderOutline() {
    clear(outline);
    outline.append(h('div.ln-ol-h', h('b', 'Lessons'), iconBtn('plus', 'Add a unit', () => addUnit(), { size: 'sm' })));
    course.units.forEach((u, ui) => {
      const uh = h('div.ln-ol-uh', { oncontextmenu: (e) => contextMenu(e, unitMenu(u, ui)) }, icon('folder', 14), h('span', u.title || 'Unit'),
        iconBtn('ellipsis', 'Unit options', (e) => dropdown(e.currentTarget, unitMenu(u, ui)), { size: 'sm', cls: 'ln-ol-act' }));
      dropTarget(uh, { unit: u, index: 0 });
      const box = h('div.ln-ol-unit', uh);
      u.lessons.forEach((l, li) => {
        const pr = M.checkLesson(l); const bad = pr.some((p) => p.level === 'error' && p.qid), warn = pr.some((p) => p.level === 'warn');
        const row = h('button.ln-ol-ls', { type: 'button', class: l === lesson ? 'on' : '', draggable: true, onclick: () => openLesson(l.id), oncontextmenu: (e) => contextMenu(e, lessonMenu(u, l, li)), title: l.title },
          icon(l.settings?.mode === 'test' ? 'clipboard' : 'notebook-pen', 14), h('span', l.title || 'Lesson'), bad ? h('i.ln-dot') : warn ? h('i.ln-dot.warn') : null, h('i', String(l.questions.length)));
        row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-ln-lesson', l.id); e.dataTransfer.effectAllowed = 'move'; });
        dropTarget(row, { unit: u, index: li });
        box.append(row);
      });
      box.append(h('button.ln-ol-add', { type: 'button', onclick: () => addLesson(u) }, icon('plus', 13), 'Add a lesson'));
      outline.append(box);
    });
  }
  function dropTarget(node, at) {
    node.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-ln-lesson')) { e.preventDefault(); node.classList.add('ln-drag-over'); } });
    node.addEventListener('dragleave', () => node.classList.remove('ln-drag-over'));
    node.addEventListener('drop', (e) => {
      node.classList.remove('ln-drag-over'); const id = e.dataTransfer.getData('text/x-ln-lesson'); if (!id) return; e.preventDefault();
      const from = M.lessonById(course, id); if (!from) return;
      edit('Move the lesson', () => { const i = from.unit.lessons.indexOf(from.lesson); from.unit.lessons.splice(i, 1); let j = at.index; if (from.unit === at.unit && i < j) j--; at.unit.lessons.splice(Math.max(0, j), 0, from.lesson); });
    });
  }
  const unitMenu = (u, ui) => [
    { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename the unit', value: u.title }); if (v?.trim()) edit('Rename the unit', () => { u.title = v.trim().slice(0, 140); }); } },
    { label: 'Add a lesson', icon: 'plus', onClick: () => addLesson(u) }, '-',
    { label: 'Move up', icon: 'arrow-up', disabled: ui === 0, onClick: () => edit('Move the unit', () => { course.units.splice(ui - 1, 0, course.units.splice(ui, 1)[0]); }) },
    { label: 'Move down', icon: 'arrow-down', disabled: ui === course.units.length - 1, onClick: () => edit('Move the unit', () => { course.units.splice(ui + 1, 0, course.units.splice(ui, 1)[0]); }) }, '-',
    { label: 'Delete the unit…', icon: 'trash-2', danger: true, disabled: course.units.length < 2, onClick: async () => {
      const n = u.lessons.reduce((a, l) => a + l.questions.length, 0);
      if (n && !(await confirmDialog({ title: `Delete “${u.title}”?`, message: `Its ${plural(u.lessons.length, 'lesson')} and ${plural(n, 'question')} are deleted too. You can undo this.`, okLabel: 'Delete unit', danger: true }))) return;
      edit('Delete the unit', () => { course.units.splice(ui, 1); if (u.lessons.includes(lesson)) lesson = M.allLessons(course)[0]?.lesson || null; });
    } },
  ];
  const lessonMenu = (u, l, li) => [
    { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename the lesson', value: l.title }); if (v?.trim()) edit('Rename the lesson', () => { l.title = v.trim().slice(0, 140); }); } },
    { label: 'Try it', icon: 'play', disabled: !l.questions.length, onClick: () => opts.play(l) },
    { label: 'Duplicate', icon: 'copy', onClick: () => { const c = M.cloneLesson(l); c.title = `${l.title} (copy)`; edit('Duplicate the lesson', () => u.lessons.splice(li + 1, 0, c)); openLesson(c.id); } }, '-',
    { label: 'Move up', icon: 'arrow-up', disabled: li === 0, onClick: () => edit('Move the lesson', () => u.lessons.splice(li - 1, 0, u.lessons.splice(li, 1)[0])) },
    { label: 'Move down', icon: 'arrow-down', disabled: li === u.lessons.length - 1, onClick: () => edit('Move the lesson', () => u.lessons.splice(li + 1, 0, u.lessons.splice(li, 1)[0])) },
    { label: 'Move to unit', icon: 'move', disabled: course.units.length < 2, submenu: course.units.filter((x) => x !== u).map((x) => ({ label: x.title, onClick: () => edit('Move the lesson', () => { u.lessons.splice(u.lessons.indexOf(l), 1); x.lessons.push(l); }) })) }, '-',
    { label: 'Delete the lesson…', icon: 'trash-2', danger: true, onClick: () => deleteLesson(u, l) },
  ];
  function addUnit() { const u = M.newUnit(`Unit ${course.units.length + 1}`); edit('Add a unit', () => course.units.push(u)); openLesson(u.lessons[0].id); }
  function addLesson(u) { const l = M.newLesson(`Lesson ${u.lessons.length + 1}`); edit('Add a lesson', () => u.lessons.push(l)); openLesson(l.id); setTimeout(() => main.querySelector('.ln-title-in')?.select(), 30); }
  async function deleteLesson(u, l) {
    if (l.questions.length && !(await confirmDialog({ title: `Delete “${l.title}”?`, message: `Its ${plural(l.questions.length, 'question')} are deleted too. You can undo this.`, okLabel: 'Delete lesson', danger: true }))) return;
    edit('Delete the lesson', () => {
      u.lessons.splice(u.lessons.indexOf(l), 1);
      if (!course.units.some((x) => x.lessons.length)) u.lessons.push(M.newLesson('Lesson 1'));
      if (l === lesson) lesson = M.allLessons(course)[0]?.lesson || null;
    });
  }
  function openLesson(id, qid = null) { const f = M.lessonById(course, id); if (!f) return; lesson = f.lesson; openQ = qid; renderAll(); main.scrollTop = 0; if (qid) requestAnimationFrame(() => main.querySelector(`[data-qid="${qid}"]`)?.scrollIntoView({ block: 'center' })); }

  /* ---------------- The lesson ---------------- */
  function renderMain() {
    clear(main); if (!lesson) { main.append(h('div.ln-edm-in', h('p.ln-muted', 'Add a lesson on the left to start.'))); return; }
    const L = lesson; const st = L.settings;
    const title = keep(h('input.ln-title-in', { value: L.title, placeholder: 'Lesson title', 'aria-label': 'Lesson title', maxLength: 140 }));
    title.addEventListener('input', () => { cp('Rename the lesson', true); L.title = title.value; soon(); });
    title.addEventListener('change', () => { if (!L.title.trim()) { L.title = 'Lesson'; title.value = L.title; } renderOutline(); opts.touch(); });
    const desc = keep(h('input.ln-desc-in', { value: L.desc || '', placeholder: 'What this lesson is about (optional)', maxLength: 400 }));
    desc.addEventListener('input', () => { cp('Edit the description', true); L.desc = desc.value; opts.touch(); });
    const makeBtn = button({ label: 'Make questions', icon: 'wand-sparkles', iconRight: 'chevron-down', size: 'sm', onClick: (e) => dropdown(e.currentTarget, [
      { label: ai.hasAny('chat') ? 'With AI, about a topic…' : 'With AI, about a topic (set up AI first)…', icon: 'sparkles', onClick: () => opts.makers.topic(L) },
      { label: 'From notes or a word list…', icon: 'list-checks', onClick: () => opts.makers.notes(L) },
      { label: 'Math practice…', icon: 'calculator', onClick: () => opts.makers.math(L) }], { minWidth: 260 }) });
    const bar = h('div.ln-edbar',
      h('span.ln-pill', icon('list-checks', 13), plural(L.questions.length, 'question')),
      h('span.ln-pill', icon(st.mode === 'test' ? 'clipboard' : 'repeat', 13), st.mode === 'test' ? `Test${st.passMark ? ` · pass at ${st.passMark}%` : ''}${st.timeLimit ? ` · ${st.timeLimit} min` : ''}` : 'Practice'),
      button({ label: 'Lesson settings', icon: 'sliders-horizontal', size: 'sm', onClick: (e) => settingsPop(e.currentTarget) }),
      makeBtn, h('span.ln-grow'),
      button({ label: 'Try it', icon: 'play', variant: 'primary', size: 'sm', disabled: !L.questions.length, onClick: () => opts.play(L) }));
    const list = h('div.ln-qlist');
    L.questions.forEach((q, i) => list.append(card(q, i)));
    const add = h('div.ln-add', h('div.ln-add-h', icon('plus', 16), L.questions.length ? 'Add a question' : 'Add the first question'),
      h('div.ln-types', ...TYPE_ORDER.map((t) => h('button.ln-type', { type: 'button', title: TYPES[t].desc, onclick: () => addQuestion(t) }, icon(TYPES[t].icon, 16), TYPES[t].label))));
    main.append(h('div.ln-edm-in', h('div.ln-edh', title), desc, bar, list, add));
  }
  function settingsPop(anchor) {
    const L = lesson; const st = L.settings;
    const set = (k, v, label = 'Change lesson settings') => { edit(label, () => { st[k] = v; }, { render: false }); renderMain(); };
    const n = (k, min, max, suffix) => { const i = keep(h('input.ln-in.sm', { type: 'number', min, max, value: st[k] || 0 })); i.addEventListener('change', () => set(k, Math.max(min, Math.min(max, Math.round(+i.value || 0))))); return h('span.ln-row', i, suffix ? h('span.ln-muted', suffix) : null); };
    popover(anchor, h('div.ln-set', { style: { padding: '12px', width: '330px' } },
      segmented({ value: st.mode, options: [{ value: 'practice', label: 'Practice', icon: 'repeat' }, { value: 'test', label: 'Test', icon: 'clipboard' }], onChange: (v) => set('mode', v) }),
      h('div.ln-help', st.mode === 'test' ? 'A test shows no answers until the end and gives a score. Flashcards and “Say it” questions are left out.' : 'Practice shows the answer after each question and asks missed questions again at the end.'),
      toggle({ label: 'Shuffle the questions', value: st.shuffle, onChange: (v) => set('shuffle', v) }),
      toggle({ label: 'Shuffle answers and pairs', value: st.shuffleChoices !== false, onChange: (v) => set('shuffleChoices', v) }),
      st.mode !== 'test' ? toggle({ label: 'Ask missed questions again', value: st.retry !== false, onChange: (v) => set('retry', v) }) : null,
      field('Ask only', n('pick', 0, 500, '(0 asks every question)')),
      st.mode === 'test' ? field('Pass mark', n('passMark', 0, 100, '%')) : null,
      st.mode === 'test' ? field('Time limit', n('timeLimit', 0, 600, 'minutes (0 for none)')) : null,
      st.mode === 'test' ? toggle({ label: 'Show the right answers at the end', value: st.showAnswers !== 'never', onChange: (v) => set('showAnswers', v ? 'end' : 'never') }) : null,
    ), { width: 340 });
  }
  function addQuestion(type, init) {
    const q = M.newQuestion(type, init); edit('Add a question', () => lesson.questions.push(q)); openQ = q.id; renderAll();
    requestAnimationFrame(() => { const c = main.querySelector(`[data-qid="${q.id}"]`); c?.scrollIntoView({ block: 'center', behavior: 'smooth' }); c?.querySelector('textarea, input')?.focus(); });
    return q;
  }
  /** Add questions made elsewhere (AI, makers, the assistant) to the open lesson, or to another one. */
  function addQuestions(qs, target = lesson) {
    if (!qs.length || !target) return;
    edit(qs.length === 1 ? 'Add a question' : `Add ${qs.length} questions`, () => target.questions.push(...qs), { render: false });
    if (target !== lesson) lesson = target; openQ = null; renderAll();
    requestAnimationFrame(() => main.querySelector(`[data-qid="${qs[0].id}"]`)?.scrollIntoView({ block: 'center' }));
  }

  /* ---------------- Question cards ---------------- */
  function summary(q) { const t = q.type === 'blanks' ? parseBlanks(q.text).map((p) => (p.answers ? '___' : p.text)).join('') : q.prompt; return (t || '').replace(/\s+/g, ' ').trim(); }
  function card(q, i) {
    const open = q.id === openQ; const pr = problems(q); const bad = pr.some((p) => p.level === 'error');
    const sum = summary(q);
    const typeBtn = h('button.ln-qt', { type: 'button', title: 'Change the question type', onclick: (e) => { e.stopPropagation(); typeMenu(e.currentTarget, q); } }, icon(TYPES[q.type].icon, 13), TYPES[q.type].short, icon('chevron-down', 12));
    const acts = h('div.ln-qacts', { onclick: (e) => e.stopPropagation() },
      ai.hasAny('chat') ? iconBtn('sparkles', 'AI help for this question', (e) => dropdown(e.currentTarget, aiMenu(q), { minWidth: 240, alignRight: true }), { size: 'sm' }) : null,
      iconBtn('play', 'Try this question', () => opts.play({ id: 'try-' + q.id, title: lesson.title, settings: { ...lesson.settings, mode: 'practice', retry: false, pick: 0 }, questions: [q] }, { single: true }), { size: 'sm' }),
      iconBtn('copy', 'Duplicate', () => { const c = M.cloneQuestion(q); edit('Duplicate the question', () => lesson.questions.splice(i + 1, 0, c), { render: false }); openQ = c.id; renderAll(); }, { size: 'sm' }),
      iconBtn('ellipsis', 'More', (e) => dropdown(e.currentTarget, [
        { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onClick: () => moveQ(i, -1) }, { label: 'Move down', icon: 'arrow-down', disabled: i === lesson.questions.length - 1, onClick: () => moveQ(i, 1) },
        { label: 'Move to lesson', icon: 'move', submenu: M.allLessons(course).filter((x) => x.lesson !== lesson).map((x) => ({ label: `${x.unit.title} › ${x.lesson.title}`, onClick: () => edit('Move the question', () => { lesson.questions.splice(lesson.questions.indexOf(q), 1); x.lesson.questions.push(q); }) })) },
        { label: 'Copy to lesson', icon: 'copy-plus', submenu: M.allLessons(course).filter((x) => x.lesson !== lesson).map((x) => ({ label: `${x.unit.title} › ${x.lesson.title}`, onClick: () => { edit('Copy the question', () => x.lesson.questions.push(M.cloneQuestion(q))); toast(`Copied to “${x.lesson.title}”.`); } })) }, '-',
        { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => deleteQ(i) }], { alignRight: true }), { size: 'sm' }));
    const head = h('div.ln-qc-h', { onclick: () => { openQ = open ? null : q.id; renderMain(); if (!open) requestAnimationFrame(() => main.querySelector(`[data-qid="${q.id}"] textarea, [data-qid="${q.id}"] input`)?.focus()); } },
      h('span.ln-qn', String(i + 1)), typeBtn, h('span.ln-qs' + (sum ? '' : '.empty'), sum || (open ? '' : 'Not written yet')), acts);
    const c = h('div.ln-qc', { class: [open && 'open', (q.ai || q.made) && 'flagged', bad && !open && 'bad'].filter(Boolean).join(' '), dataset: { qid: q.id } }, head);
    if (open) c.append(h('div.ln-qc-b', body(q)));
    c.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); openQ = null; renderMain(); } });
    return c;
  }
  function typeMenu(anchor, q) {
    const pop = popover(anchor, h('div.ln-type-menu', ...TYPE_ORDER.map((t) => h('button.ln-type', { type: 'button', title: TYPES[t].desc, onclick: () => { pop?.close?.(); if (t !== q.type) changeType(q, t); } }, icon(TYPES[t].icon, 15), TYPES[t].label))), { width: 392 });
  }
  function changeType(q, t) { const i = lesson.questions.indexOf(q); const n = M.convertQuestion(q, t); edit('Change the question type', () => { lesson.questions[i] = n; }, { render: false }); openQ = n.id; renderAll(); }
  function moveQ(i, d) { const j = i + d; if (j < 0 || j >= lesson.questions.length) return; edit('Move the question', () => { const [q] = lesson.questions.splice(i, 1); lesson.questions.splice(j, 0, q); }); }
  function deleteQ(i) {
    const q = lesson.questions[i]; edit('Delete the question', () => lesson.questions.splice(i, 1));
    toast('Question deleted.', { action: { label: 'Undo', onClick: () => hist.undo() } }); if (openQ === q.id) openQ = null;
  }
  function aiMenu(q) {
    const busy = async (label, fn) => { const t = toast(`${label}…`, { ms: 0 }); try { await fn(); } catch (e) { toast('AI could not help: ' + (e.message || e), { kind: 'error' }); } finally { t(); } };
    return [
      (q.type === 'choice' || q.type === 'multi') ? { label: 'Suggest wrong answers', icon: 'shuffle', onClick: () => busy('Thinking of wrong answers', async () => {
        const list = K.readList(await ai.complete(K.wrongAnswersPrompt(q, 3, course), { temperature: 0.7, maxTokens: 300 })); if (!list.length) throw new Error('no answers came back');
        edit('Suggest wrong answers', () => { const empty = q.choices.filter((c) => !c.text.trim() && !q.answer.includes(c.id)); for (const w of list) { const slot = empty.shift(); if (slot) slot.text = w; else if (q.choices.length < 8) q.choices.push({ id: rid('a'), text: w }); } q.ai = true; });
      }) } : null,
      { label: 'Write a hint', icon: 'lightbulb', onClick: () => busy('Writing a hint', async () => { const t = (await ai.complete(K.hintPrompt(q, course), { temperature: 0.5, maxTokens: 160 })).trim(); if (t) edit('Write a hint', () => { q.hint = t.slice(0, 600); q.ai = true; }); }) },
      { label: 'Write an explanation', icon: 'message-square-text', onClick: () => busy('Writing an explanation', async () => { const t = (await ai.complete(K.explanationPrompt(q, course), { temperature: 0.4, maxTokens: 220 })).trim(); if (t) edit('Write an explanation', () => { q.explain = t.slice(0, 1200); q.ai = true; }); }) },
    ].filter(Boolean);
  }

  /* ---------------- Fields ---------------- */
  const track = (inp) => { inp.addEventListener('focus', () => { lastInput = inp; }); return keep(inp); };
  function textIn(value, onInput, { placeholder = '', cls = '', onEnter, label = 'Edit text', max = 600 } = {}) {
    const i = track(h('input.ln-in' + (cls ? '.' + cls : ''), { value: value ?? '', placeholder, maxLength: max }));
    i.addEventListener('input', () => { cp(label, true); onInput(i.value); course.updated = Date.now(); soon(); });
    if (onEnter) i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onEnter(); } });
    return i;
  }
  function areaIn(value, onInput, { placeholder = '', rows = 2, cls = '', label = 'Edit text', max = 4000 } = {}) {
    const t = track(h('textarea.ln-ta' + (cls ? '.' + cls : ''), { rows, placeholder, maxLength: max })); t.value = value ?? '';
    const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(320, t.scrollHeight + 2) + 'px'; };
    t.addEventListener('input', () => { cp(label, true); onInput(t.value); fit(); course.updated = Date.now(); soon(); }); requestAnimationFrame(fit);
    return t;
  }
  const lab = (text, note) => h('div.ln-flabel', text, note ? h('span', { style: { textTransform: 'none', letterSpacing: 0, fontWeight: 500 } }, '· ' + note) : null);
  const addRow = (label, onClick) => h('button.ln-addrow', { type: 'button', onclick: onClick }, icon('plus', 13), label);
  const focusLast = (box) => requestAnimationFrame(() => { const all = box.querySelectorAll('input.ln-in'); all[all.length - 1]?.focus(); });

  function body(q) {
    const out = [];
    if (q.ai || q.made) out.push(h('div.ln-flag', icon('sparkles', 16), h('span', q.ai ? 'AI wrote this. Check that it is right and reads well.' : 'This was made automatically. Check that it reads well.'),
      button({ label: 'Looks right', icon: 'check', size: 'sm', onClick: () => edit('Mark as checked', () => { delete q.ai; delete q.made; }) })));
    const promptLabel = { blanks: 'Instructions (optional)', flashcard: 'Front of the card', speak: 'Instructions', hotspot: 'Question', open: 'Question' }[q.type] || 'Question';
    if (q.type !== 'blanks' || q.prompt) out.push(h('div.ln-f', lab(promptLabel), areaIn(q.prompt, (v) => { q.prompt = v; }, { cls: 'big', placeholder: q.type === 'flashcard' ? 'A word, a question or a picture' : q.type === 'truefalse' ? 'Write a sentence that is true or false' : 'Write the question', max: 2000 })));
    if (q.type !== 'hotspot') out.push(mediaRow(q));
    out.push(...typeFields(q));
    const pr = problems(q); if (pr.length) out.push(h('div', ...pr.map((p) => h('div.ln-prob' + (p.level === 'warn' ? '.warn' : ''), icon(p.level === 'warn' ? 'triangle-alert' : 'circle-alert', 14), p.text))));
    out.push(moreOptions(q));
    return out;
  }
  function mediaRow(q, key = 'image', label = 'Picture') {
    const row = h('div.ln-media');
    const draw = () => {
      clear(row);
      if (q[key]) row.append(h('span.ln-thumb', h('img', { src: opts.media(q[key]), alt: '' }), iconBtn('x', 'Remove the picture', () => { edit('Remove the picture', () => { delete q[key]; }, { render: false }); draw(); }, { size: 'sm', cls: 'ln-thumb-x' })));
      else row.append(button({ label: `Add a ${label.toLowerCase()}`, icon: 'image-plus', size: 'sm', variant: 'ghost', onClick: async () => { const ref = await pickImage(); if (ref) { edit('Add a picture', () => { q[key] = ref; }, { render: false }); draw(); } } }));
      if (key === 'image') {
        if (q.audio) row.append(h('span.ln-audio', icon('volume-2', 14), 'Sound', iconBtn('play', 'Play', () => new Audio(opts.media(q.audio)).play().catch(() => { }), { size: 'sm' }), iconBtn('x', 'Remove the sound', () => { edit('Remove the sound', () => { delete q.audio; }, { render: false }); draw(); }, { size: 'sm' })));
        else row.append(button({ label: 'Add a sound', icon: 'volume-2', size: 'sm', variant: 'ghost', onClick: (e) => dropdown(e.currentTarget, [
          { label: 'Record with the microphone…', icon: 'mic', onClick: () => record(row, (ref) => { edit('Record a sound', () => { q.audio = ref; }, { render: false }); draw(); }) },
          { label: 'Choose a sound file…', icon: 'folder-open', onClick: async () => { const ref = await pickAudio(); if (ref) { edit('Add a sound', () => { q.audio = ref; }, { render: false }); draw(); } } }]) }));
      }
    };
    draw(); return row;
  }
  async function pickImage() {
    const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return null;
    if (f.size > 12e6) { toast('That picture is over 12 MB. Choose a smaller one.', { kind: 'warn' }); return null; }
    const rec = await project.assets.add(f, { name: f.name, type: 'image', internal: true, meta: { app: 'learn' } }); await project.assets.url(rec.id); return { asset: rec.id };
  }
  async function pickAudio() {
    const [f] = await pickFiles({ accept: 'audio/*' }); if (!f) return null;
    if (f.size > 15e6) { toast('That sound is over 15 MB. Choose a shorter one.', { kind: 'warn' }); return null; }
    const rec = await project.assets.add(f, { name: f.name, type: 'audio', internal: true, meta: { app: 'learn' } }); await project.assets.url(rec.id); return { asset: rec.id };
  }
  function record(anchor, done) {
    let rec = null, stream = null, chunks = [], t0 = 0, tick = null;
    const status = h('span.ln-muted', 'Click Record and speak.'); const recBtn = button({ label: 'Record', icon: 'mic', variant: 'primary', size: 'sm', onClick: () => (rec?.state === 'recording' ? rec.stop() : start()) });
    const pop = popover(anchor, h('div.ln-set', { style: { padding: '12px', width: '280px' } }, h('b', 'Record a sound'), status, h('div.ln-row', recBtn)), { width: 290, onClose: () => { if (rec?.state === 'recording') rec.stop(); stream?.getTracks().forEach((t) => t.stop()); clearInterval(tick); } });
    async function start() {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { status.textContent = 'The microphone is not available. Check that Enterprise may use it.'; return; }
      chunks = []; rec = new MediaRecorder(stream); rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 200) { status.textContent = 'Nothing was recorded. Try again.'; recBtn.querySelector('span').textContent = 'Record'; return; }
        const a = await project.assets.add(blob, { name: 'Recording.webm', type: 'audio', internal: true, meta: { app: 'learn' } }); await project.assets.url(a.id);
        pop?.close?.(); done({ asset: a.id });
      };
      rec.start(); t0 = Date.now(); recBtn.querySelector('span').textContent = 'Stop';
      tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); status.textContent = `Recording… ${s} s`; if (s >= 30) rec.stop(); }, 250);
    }
  }
  function moreOptions(q) {
    const typed = q.type === 'type' || (q.type === 'blanks' && !q.bank);
    const d = h('details.ln-more', h('summary', icon('sliders-horizontal', 13), 'More options: hint, explanation, read aloud'),
      h('div.ln-more-b',
        h('div.ln-f', lab('Hint', 'shown when the learner asks for one'), textIn(q.hint, (v) => { q.hint = v; }, { placeholder: 'A clue that does not give the answer away' })),
        h('div.ln-f', lab('Explanation', 'shown after the answer'), areaIn(q.explain, (v) => { q.explain = v; }, { placeholder: 'Why the right answer is right' })),
        h('div.ln-f', lab('Read aloud', course.target ? `in ${K.langName(course.target)}` : 'with the computer’s voice'), textIn(q.say, (v) => { if (v) q.say = v; else delete q.say; }, { placeholder: 'Words to say out loud, like a word to learn' })),
        h('div.ln-opts',
          (q.say || q.audio) && q.type !== 'flashcard' ? toggle({ label: 'Listening question: play the sound instead of showing it', value: !!q.listen, onChange: (v) => edit('Change listening', () => { if (v) q.listen = true; else delete q.listen; }, { render: false }) }) : null,
          typed ? toggle({ label: 'Exact spelling (no typos)', value: !!q.exact, onChange: (v) => edit('Change checking', () => { if (v) q.exact = true; else delete q.exact; }, { render: false }) }) : null,
          typed ? toggle({ label: 'Capital letters matter', value: !!q.case, onChange: (v) => edit('Change checking', () => { if (v) q.case = true; else delete q.case; }, { render: false }) }) : null,
          typed ? toggle({ label: 'Accents matter', value: !!q.accents, onChange: (v) => edit('Change checking', () => { if (v) q.accents = true; else delete q.accents; }, { render: false }) }) : null,
          h('label.ln-row', h('span.ln-muted', 'Points'), (() => { const i = keep(h('input.ln-in.sm', { type: 'number', min: 0, max: 100, value: q.points ?? 1, style: { width: '72px' } })); i.addEventListener('change', () => edit('Change points', () => { q.points = Math.max(0, Math.min(100, +i.value || 0)); }, { render: false })); return i; })()),
          button({ label: 'Symbols', icon: 'sigma', size: 'sm', variant: 'ghost', title: 'Letters with accents and math symbols', onClick: (e) => symbols(e.currentTarget) }))));
    if (q.hint || q.explain || q.say || q.exact || q.case || q.accents || (q.points ?? 1) !== 1) d.open = true;
    return d;
  }
  function symbols(anchor) {
    const target = lastInput;
    popover(anchor, h('div.ln-symbols', { style: { padding: '8px', width: '300px' } }, ...SYMBOLS.map((s) => h('button.ln-sym', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => {
      if (!target || !target.isConnected) { toast('Click in a text box first, then pick a symbol.'); return; }
      const a = target.selectionStart ?? target.value.length, b = target.selectionEnd ?? a; target.value = target.value.slice(0, a) + s + target.value.slice(b); target.selectionStart = target.selectionEnd = a + s.length; target.focus(); target.dispatchEvent(new Event('input'));
    } }, s))), { width: 310 });
  }

  /* ---------------- Fields for each type ---------------- */
  function typeFields(q) {
    switch (q.type) {
      case 'choice': case 'multi': return choicesEd(q);
      case 'truefalse': return [h('div.ln-f', lab('The sentence is'), segmented({ value: q.answer ? 't' : 'f', options: [{ value: 't', label: 'True', icon: 'check' }, { value: 'f', label: 'False', icon: 'x' }], onChange: (v) => edit('Change the answer', () => { q.answer = v === 't'; }, { render: false }) }))];
      case 'match': return pairsEd(q);
      case 'type': return listEd(q, 'answers', { label: 'Right answer', more: 'Also accept', add: 'Also accept another answer', help: 'Capitals, punctuation and small typos are forgiven unless you turn that off under More options.' });
      case 'speak': return [h('div.ln-f', lab('What to say'), textIn(q.answer, (v) => { q.answer = v; }, { placeholder: 'A word or sentence', max: 300 })), h('div.ln-help', 'With a microphone, Enterprise listens and checks it (speech is turned into text on this computer). Without one, learners say it and mark it themselves.')];
      case 'blanks': return blanksEd(q);
      case 'order': return orderEd(q);
      case 'words': return wordsEd(q);
      case 'number': return numberEd(q);
      case 'sort': return sortEd(q);
      case 'hotspot': return hotspotEd(q);
      case 'flashcard': return [h('div.ln-f', lab('Back of the card'), areaIn(q.back, (v) => { q.back = v; }, { placeholder: 'The answer, meaning or translation' })), h('div.ln-f', lab('Picture on the back'), mediaRow(q, 'backImage', 'Picture'))];
      case 'open': return [h('div.ln-f', lab('A good answer', 'learners compare theirs with it'), areaIn(q.sample, (v) => { q.sample = v; }, { rows: 3, placeholder: 'What a good answer says' })),
        h('label.ln-row', h('span.ln-muted', 'Aim for about'), (() => { const i = keep(h('input.ln-in.sm', { type: 'number', min: 0, max: 2000, value: q.words || '' })); i.addEventListener('change', () => edit('Change the length', () => { if (+i.value > 0) q.words = Math.round(+i.value); else delete q.words; }, { render: false })); return i; })(), h('span.ln-muted', 'words'))];
    }
    return [];
  }
  function choicesEd(q) {
    const multi = q.type === 'multi'; const box = h('div.ln-list');
    const draw = () => {
      clear(box);
      q.choices.forEach((c, i) => {
        const right = q.answer.includes(c.id);
        const mark = h('button.ln-mark' + (multi ? '.sq' : ''), { type: 'button', class: right ? 'on' : '', title: right ? 'A right answer' : 'Mark as right', 'aria-pressed': String(right), onclick: () => { edit('Mark the right answer', () => { if (multi) q.answer = right ? q.answer.filter((x) => x !== c.id) : [...q.answer, c.id]; else q.answer = [c.id]; }, { render: false }); draw(); soon(); } }, icon('check', 15));
        const inp = textIn(c.text, (v) => { c.text = v; }, { placeholder: right ? 'The right answer' : 'A wrong answer', cls: right ? 'right' : '', onEnter: () => { if (i === q.choices.length - 1 && q.choices.length < 10) { edit('Add an answer', () => q.choices.push({ id: rid('a'), text: '' }), { render: false }); draw(); focusLast(box); } else box.querySelectorAll('input.ln-in')[i + 1]?.focus(); } });
        const pic = c.image ? h('span.ln-thumb', h('img', { src: opts.media(c.image), alt: '', style: { maxHeight: '34px' } }), iconBtn('x', 'Remove the picture', () => { edit('Remove the picture', () => { delete c.image; }, { render: false }); draw(); }, { size: 'sm', cls: 'ln-thumb-x' }))
          : iconBtn('image-plus', 'Add a picture to this answer', async () => { const ref = await pickImage(); if (ref) { edit('Add a picture', () => { c.image = ref; }, { render: false }); draw(); } }, { size: 'sm' });
        const del = q.choices.length > 2 ? iconBtn('x', 'Remove this answer', () => { edit('Remove an answer', () => { q.choices.splice(i, 1); q.answer = q.answer.filter((x) => x !== c.id); if (!multi && !q.answer.length && q.choices[0]) q.answer = [q.choices[0].id]; }, { render: false }); draw(); soon(); }, { size: 'sm' }) : null;
        box.append(h('div.ln-li', mark, inp, pic, del));
      });
      if (q.choices.length < 10) box.append(addRow('Add an answer', () => { edit('Add an answer', () => q.choices.push({ id: rid('a'), text: '' }), { render: false }); draw(); focusLast(box); }));
    };
    draw();
    return [h('div.ln-f', lab('Answers', multi ? 'tick every right answer' : 'tick the right one; the order is shuffled'), box)];
  }
  function pairsEd(q) {
    const box = h('div.ln-list');
    const draw = () => {
      clear(box);
      q.pairs.forEach((p, i) => {
        const left = textIn(p.left, (v) => { p.left = v; }, { placeholder: 'Left', max: 300 });
        const right = textIn(p.right, (v) => { p.right = v; }, { placeholder: 'Its partner', max: 300, onEnter: () => { if (i === q.pairs.length - 1 && q.pairs.length < 12) { edit('Add a pair', () => q.pairs.push({ id: rid('p'), left: '', right: '' }), { render: false }); draw(); requestAnimationFrame(() => box.querySelectorAll('input.ln-in')[q.pairs.length * 2 - 2]?.focus()); } } });
        const pic = p.image ? h('span.ln-thumb', h('img', { src: opts.media(p.image), alt: '', style: { maxHeight: '34px' } }), iconBtn('x', 'Remove the picture', () => { edit('Remove the picture', () => { delete p.image; }, { render: false }); draw(); }, { size: 'sm', cls: 'ln-thumb-x' }))
          : iconBtn('image-plus', 'Use a picture on the left', async () => { const ref = await pickImage(); if (ref) { edit('Add a picture', () => { p.image = ref; }, { render: false }); draw(); } }, { size: 'sm' });
        box.append(h('div.ln-li', h('span.ln-li-n', String(i + 1)), left, pic, h('span.ln-arrow', icon('arrow-right', 15)), right, q.pairs.length > 2 ? iconBtn('x', 'Remove this pair', () => { edit('Remove a pair', () => q.pairs.splice(i, 1), { render: false }); draw(); }, { size: 'sm' }) : null));
      });
      if (q.pairs.length < 12) box.append(addRow('Add a pair', () => { edit('Add a pair', () => q.pairs.push({ id: rid('p'), left: '', right: '' }), { render: false }); draw(); requestAnimationFrame(() => box.querySelectorAll('input.ln-in')[q.pairs.length * 2 - 2]?.focus()); }));
    };
    draw();
    return [h('div.ln-f', lab('Pairs', 'the right side is shuffled'), box)];
  }
  function listEd(q, key, { label, more, add, help }) {
    const box = h('div.ln-list');
    const draw = () => {
      clear(box);
      q[key].forEach((a, i) => box.append(h('div.ln-li', textIn(a, (v) => { q[key][i] = v; }, { placeholder: i ? more : label, cls: i ? '' : 'right', onEnter: () => { edit(add, () => q[key].push(''), { render: false }); draw(); focusLast(box); } }),
        i ? iconBtn('x', 'Remove', () => { edit('Remove an answer', () => q[key].splice(i, 1), { render: false }); draw(); }, { size: 'sm' }) : null)));
      if (q[key].length < 20) box.append(addRow(add, () => { edit(add, () => q[key].push(''), { render: false }); draw(); focusLast(box); }));
    };
    draw();
    return [h('div.ln-f', lab(label), box), help ? h('div.ln-help', help) : null];
  }
  function blanksEd(q) {
    const prev = h('div.ln-help');
    const showPrev = () => { const parts = parseBlanks(q.text); const n = parts.filter((p) => p.answers).length; clear(prev).append(n ? `Learners see: ${parts.map((p) => (p.answers ? '_____' : p.text)).join('')}  (${plural(n, 'blank')})` : 'Put each missing word in [square brackets]. Give other right answers with a bar: [colour|color].'); };
    const ta = areaIn(q.text, (v) => { q.text = v; showPrev(); }, { rows: 3, cls: 'big', placeholder: 'The Sun is a [star]. The Earth goes around the [Sun].' });
    const wrap = button({ label: 'Make the selected word a blank', icon: 'brackets', size: 'sm', variant: 'ghost', onClick: () => {
      const a = ta.selectionStart, b = ta.selectionEnd; if (a === b) { toast('Select a word in the sentence first.'); ta.focus(); return; }
      const sel = ta.value.slice(a, b).trim(); if (!sel || sel.includes('[')) return; const lead = ta.value.slice(a, b).match(/^\s*/)[0], trail = ta.value.slice(a, b).match(/\s*$/)[0];
      ta.value = ta.value.slice(0, a) + lead + `[${sel}]` + trail + ta.value.slice(b); ta.dispatchEvent(new Event('input')); ta.focus();
    } });
    showPrev();
    const bankT = toggle({ label: 'Word bank: learners pick the words instead of typing', value: !!q.bank, onChange: (v) => edit('Change the word bank', () => { if (v) q.bank = true; else delete q.bank; }) });
    const extra = q.bank ? h('div.ln-f', lab('Extra words for the bank', 'separate with commas'), textIn((q.extra || []).join(', '), (v) => { q.extra = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12); }, { placeholder: 'Wrong words that make it harder' })) : null;
    return [h('div.ln-f', lab('Sentence'), ta, h('div.ln-row', wrap)), prev, bankT, extra];
  }
  function orderEd(q) {
    const box = h('div.ln-list');
    const draw = () => {
      clear(box);
      q.items.forEach((it, i) => {
        const row = h('div.ln-li', h('span.ln-handle', { title: 'Drag to move' }, icon('grip-vertical', 15)), h('span.ln-li-n', String(i + 1)),
          textIn(it.text, (v) => { it.text = v; }, { placeholder: i === 0 ? 'First' : i === q.items.length - 1 ? 'Last' : 'Next', onEnter: () => { if (i === q.items.length - 1 && q.items.length < 12) { edit('Add an item', () => q.items.push({ id: rid('i'), text: '' }), { render: false }); draw(); focusLast(box); } else box.querySelectorAll('input.ln-in')[i + 1]?.focus(); } }),
          iconBtn('arrow-up', 'Move up', () => { if (i) { edit('Move an item', () => q.items.splice(i - 1, 0, q.items.splice(i, 1)[0]), { render: false }); draw(); } }, { size: 'sm', disabled: i === 0 }),
          iconBtn('arrow-down', 'Move down', () => { if (i < q.items.length - 1) { edit('Move an item', () => q.items.splice(i + 1, 0, q.items.splice(i, 1)[0]), { render: false }); draw(); } }, { size: 'sm', disabled: i === q.items.length - 1 }),
          q.items.length > 2 ? iconBtn('x', 'Remove', () => { edit('Remove an item', () => q.items.splice(i, 1), { render: false }); draw(); }, { size: 'sm' }) : null);
        dragRow(row, row.querySelector('.ln-handle'), box, i, (from, to) => { edit('Move an item', () => q.items.splice(to, 0, q.items.splice(from, 1)[0]), { render: false }); draw(); });
        box.append(row);
      });
      if (q.items.length < 12) box.append(addRow('Add an item', () => { edit('Add an item', () => q.items.push({ id: rid('i'), text: '' }), { render: false }); draw(); focusLast(box); }));
    };
    draw();
    return [h('div.ln-f', lab('Items in the right order', 'learners see them shuffled'), box)];
  }
  function dragRow(row, handle, box, i, move) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const rows = [...box.querySelectorAll('.ln-li')]; let to = i; row.style.opacity = '.6';
      const mv = (ev) => { to = 0; for (const r of rows) { if (r === row) continue; const b = r.getBoundingClientRect(); if (ev.clientY > b.top + b.height / 2) to++; } rows.forEach((r) => { r.style.boxShadow = ''; }); const tgt = rows.filter((r) => r !== row)[to]; if (tgt) tgt.style.boxShadow = 'inset 0 2px 0 var(--accent)'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); row.style.opacity = ''; rows.forEach((r) => { r.style.boxShadow = ''; }); if (to !== i) move(i, to); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  function wordsEd(q) {
    const prev = h('div.ln-help');
    const showPrev = () => { const t = tilesOf(q.answer); clear(prev).append(t.length ? `Tiles: ${[...t, ...(q.extra || [])].join(' · ')}` : 'Write the sentence; each word becomes a tile.'); };
    showPrev(); if (!Array.isArray(q.alts)) q.alts = [];
    return [h('div.ln-f', lab('The sentence'), textIn(q.answer, (v) => { q.answer = v; showPrev(); }, { placeholder: 'I like green apples', cls: 'right', max: 400 })),
      h('div.ln-f', lab('Extra words', 'wrong tiles that make it harder; separate with commas'), textIn((q.extra || []).join(', '), (v) => { q.extra = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8); showPrev(); }, { placeholder: 'red, she' })), prev,
      ...listEd(q, 'alts', { label: 'Other right orders', more: 'Also accept', add: 'Also accept another sentence' }).slice(0, 1).map((f) => { f.firstChild.textContent = 'Also accept (optional)'; return f; })];
  }
  function numberEd(q) {
    const ans = textIn(q.answer === '' || q.answer == null ? '' : fmtNumber(+q.answer), (v) => { const n = parseNumber(v); q.answer = Number.isFinite(n) ? n : ''; }, { placeholder: '42', cls: 'num right', max: 40 });
    return [h('div.ln-row',
      h('div.ln-f', lab('Right answer'), ans),
      h('div.ln-f', lab('Allow a margin of ±'), textIn(q.tolerance ? fmtNumber(q.tolerance) : '', (v) => { const n = parseNumber(v); q.tolerance = Number.isFinite(n) ? Math.abs(n) : 0; }, { placeholder: '0', cls: 'sm', max: 20 })),
      h('div.ln-f', lab('Unit'), textIn(q.unit, (v) => { q.unit = v; }, { placeholder: 'cm, kg, °C…', cls: 'sm', max: 30 }))),
    h('div.ln-help', 'Learners can type 1.5, 1,5, 3/2 or 1 1/2. Write the answer as a fraction (like 3/4) to show it that way.'),
    h('div.ln-f', lab('Show the answer as', 'optional'), textIn(q.text, (v) => { if (v.trim()) q.text = v.trim(); else delete q.text; }, { placeholder: 'For example 3/4', cls: 'sm', max: 40 }))];
  }
  function sortEd(q) {
    const box = h('div.ln-list');
    const draw = () => {
      clear(box);
      q.groups.forEach((g, gi) => {
        const items = h('div.ln-list', { style: { paddingLeft: '26px' } });
        g.items.forEach((it, ii) => items.append(h('div.ln-li', icon('dot', 14), textIn(it.text, (v) => { it.text = v; }, { placeholder: 'Something in this group', onEnter: () => { edit('Add an item', () => g.items.push({ id: rid('i'), text: '' }), { render: false }); draw(); requestAnimationFrame(() => box.querySelectorAll('.ln-g')[gi]?.querySelectorAll('input.ln-in')[g.items.length]?.focus()); } }),
          iconBtn('x', 'Remove', () => { edit('Remove an item', () => g.items.splice(ii, 1), { render: false }); draw(); }, { size: 'sm' }))));
        items.append(addRow('Add to this group', () => { edit('Add an item', () => g.items.push({ id: rid('i'), text: '' }), { render: false }); draw(); requestAnimationFrame(() => box.querySelectorAll('.ln-g')[gi]?.querySelectorAll('input.ln-in')[g.items.length]?.focus()); }));
        box.append(h('div.ln-g', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('div.ln-li', icon('folder', 15), textIn(g.name, (v) => { g.name = v; }, { placeholder: `Group ${gi + 1} name`, cls: 'right', max: 120 }), q.groups.length > 2 ? iconBtn('x', 'Remove the group', () => { edit('Remove a group', () => q.groups.splice(gi, 1), { render: false }); draw(); }, { size: 'sm' }) : null), items));
      });
      if (q.groups.length < 6) box.append(addRow('Add a group', () => { edit('Add a group', () => q.groups.push({ id: rid('g'), name: '', items: [{ id: rid('i'), text: '' }] }), { render: false }); draw(); }));
    };
    draw();
    return [h('div.ln-f', lab('Groups and what goes in them', 'learners see everything mixed up'), box)];
  }
  function hotspotEd(q) {
    const wrap = h('div');
    const draw = () => {
      clear(wrap);
      if (!q.image) { wrap.append(button({ label: 'Choose a picture', icon: 'image-plus', onClick: async () => { const ref = await pickImage(); if (ref) { edit('Add a picture', () => { q.image = ref; }, { render: false }); draw(); soon(); } } }), h('div.ln-help', { style: { marginTop: '6px' } }, 'A map, a diagram or a photo. Then drag on it to mark the right place.')); return; }
      const img = h('img', { src: opts.media(q.image), alt: '', draggable: false }); const box = h('div.ln-hotedit', img);
      const zones = () => { box.querySelectorAll('.ln-zone').forEach((z) => z.remove()); q.targets.forEach((t, i) => box.append(h('div.ln-zone', { style: { left: t.x * 100 + '%', top: t.y * 100 + '%', width: t.w * 100 + '%', height: t.h * 100 + '%' } }, h('button', { type: 'button', title: 'Remove this place', onpointerdown: (e) => e.stopPropagation(), onclick: () => { edit('Remove a place', () => q.targets.splice(i, 1), { render: false }); zones(); soon(); } }, icon('x', 12))))); };
      box.addEventListener('pointerdown', (e) => {
        if (e.button) return; e.preventDefault(); const b = img.getBoundingClientRect(); const x0 = (e.clientX - b.left) / b.width, y0 = (e.clientY - b.top) / b.height; const z = h('div.ln-zone'); box.append(z); let r = null;
        const mv = (ev) => { const x1 = Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width)), y1 = Math.max(0, Math.min(1, (ev.clientY - b.top) / b.height)); r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; Object.assign(z.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }); };
        const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); z.remove(); if (r && r.w > 0.01 && r.h > 0.01 && q.targets.length < 8) { edit('Mark a place', () => q.targets.push(r), { render: false }); soon(); } zones(); };
        addEventListener('pointermove', mv); addEventListener('pointerup', up);
      });
      zones();
      wrap.append(box, h('div.ln-row', { style: { marginTop: '6px' } }, h('span.ln-help', 'Drag on the picture to mark the right place (up to 8). Learners click anywhere inside a green box.'), h('span.ln-grow'),
        button({ label: 'Change the picture', icon: 'image', size: 'sm', variant: 'ghost', onClick: async () => { const ref = await pickImage(); if (ref) { edit('Change the picture', () => { q.image = ref; }, { render: false }); draw(); } } })));
    };
    draw();
    return [h('div.ln-f', lab('Picture and the right place'), wrap)];
  }

  /* ---------------- Lesson check and course settings ---------------- */
  function renderChecks() {
    const box = side.querySelector('.ln-cklist'); if (!box || !lesson) return;
    const list = M.checkLesson(lesson); clear(box);
    if (!list.length) { box.append(h('div.ln-allgood', icon('circle-check', 16), 'This lesson looks good.')); return; }
    for (const p of list.slice(0, 30)) box.append(h('button.ln-ck.' + p.level, { type: 'button', onclick: () => { if (p.qid) { openQ = p.qid; renderMain(); requestAnimationFrame(() => main.querySelector(`[data-qid="${p.qid}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); } } },
      icon(p.level === 'error' ? 'circle-alert' : p.level === 'warn' ? 'triangle-alert' : 'lightbulb', 14), h('span', p.text)));
    if (list.length > 30) box.append(h('div.ln-help', `…and ${list.length - 30} more.`));
  }
  function renderSide() {
    clear(side);
    const set = (label, fn) => { edit(label, fn, { render: false }); opts.onCourseChanged?.(); renderOutline(); };
    const subject = select({ value: course.subject, options: M.SUBJECTS.map((s) => ({ value: s.id, label: s.label })), onChange: (v) => set('Change the subject', () => { const was = M.subjectOf(course.subject).color; course.subject = v; if (course.color === was) course.color = M.subjectOf(v).color; renderSide(); }) });
    const level = select({ value: course.level, options: M.LEVELS.map((l) => ({ value: l.id, label: l.label })), onChange: (v) => set('Change the level', () => { course.level = v; }) });
    const langs = [{ value: '', label: 'No other language' }, ...K.LANGS.map((l) => ({ value: l.id, label: l.label }))];
    const lang = select({ value: course.lang || 'en', options: K.LANGS.map((l) => ({ value: l.id, label: l.label })), onChange: (v) => set('Change the language', () => { course.lang = v; }) });
    const target = select({ value: course.target || '', options: langs, onChange: (v) => set('Change the language taught', () => { course.target = v; }) });
    const title = textIn(course.title, (v) => { course.title = v || 'Untitled course'; opts.onCourseChanged?.(); }, { max: 140, label: 'Rename the course' });
    const desc = areaIn(course.desc, (v) => { course.desc = v; }, { rows: 2, placeholder: 'What learners will learn', label: 'Edit the course description' });
    side.append(
      h('div', h('h3', icon('stethoscope', 14), 'Lesson check'), h('div.ln-cklist')),
      h('div.ln-set', h('h3', icon('settings', 14), 'Course'),
        h('div.ln-f', lab('Title'), title), h('div.ln-f', lab('Description'), desc),
        h('div.ln-f', lab('Subject'), subject), h('div.ln-f', lab('Learners'), level),
        h('div.ln-f', lab('Written in'), lang), h('div.ln-f', lab('Language taught', 'for read aloud and listening'), target),
        h('div.ln-f', lab('Colour'), h('div.ln-colors', ...COLORS.map((c) => h('button.ln-color', { type: 'button', class: course.color === c ? 'on' : '', style: { background: c }, title: c, onclick: () => set('Change the colour', () => { course.color = c; renderSide(); }) })))),
        toggle({ label: 'Read questions aloud', value: !!course.readAloud, onChange: (v) => set('Change read aloud', () => { if (v) course.readAloud = true; else delete course.readAloud; }) }),
        toggle({ label: 'Lessons open one after another', title: 'Learners finish each lesson before the next one opens', value: !!course.inOrder, onChange: (v) => set('Change lesson order', () => { if (v) course.inOrder = true; else delete course.inOrder; }) })));
    renderChecks();
  }
  function renderAll() { renderOutline(); renderMain(); renderSide(); }
  renderAll();

  return {
    el, hist,
    get lesson() { return lesson; },
    open: openLesson,
    addQuestions, addQuestion,
    refresh: renderAll,
    undo: () => (hist.canUndo ? (hist.undo(), true) : false), redo: () => (hist.canRedo ? (hist.redo(), true) : false),
    edit,
  };
}
