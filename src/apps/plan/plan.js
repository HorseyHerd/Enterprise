// Enterprise Plan: plan projects, events, sprints or just your week on a board, a list, a timeline or a calendar.
// The AI helps (it suggests tasks, dates, checklists and status updates you review first); you stay in charge.
import { h, clear, injectCSS, debounce, isTyping, pickFiles, fmtDate, copyText } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, showMenu, popover, modal, ask, confirmDialog, toast, segmented, toggle, select as selectBox, colorInput, progress } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { renderMarkdown } from '../../ai/markdown.js';
import * as M from './model.js';
import * as AI from './plan-ai.js';
import { createBoard } from './board.js';
import { createList } from './list.js';
import { createTimeline } from './timeline.js';
import { createCalendar } from './calendar.js';
import { createPanel } from './task-panel.js';
import { parseChips } from './parts.js';
import { CSS } from './plan-css.js';

const VIEW_IDS = ['board', 'list', 'timeline', 'calendar'];
const GROUP_NAMES = { col: 'Status', who: 'Assignee', priority: 'Priority', label: 'Label', none: 'None' };
const COLOR_NAMES = { '#8a94a6': 'Gray', '#4f86ff': 'Blue', '#f7b93e': 'Yellow', '#9b6bff': 'Purple', '#2bb3c0': 'Teal', '#34c38f': 'Green', '#ef5350': 'Red', '#ff7a45': 'Orange', '#e8467c': 'Pink', '#66bb6a': 'Leaf', '#5c6bc0': 'Indigo', '#ec407a': 'Rose', '#8d6e63': 'Brown' };
const PLAN_ICONS = ['kanban', 'target', 'rocket', 'briefcase', 'calendar-days', 'party-popper', 'graduation-cap', 'house', 'code-xml', 'megaphone', 'heart', 'dumbbell', 'plane', 'shopping-cart', 'book-open', 'palette', 'sprout', 'trophy', 'store', 'hammer'];
const safeName = (s) => String(s || 'Plan').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Plan';
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** Replaces a node's children, skipping empty ones (DOM append would turn null into the text "null"). */
const put = (node, ...kids) => { clear(node).append(...kids.filter((k) => k != null && k !== false)); return node; };

export default async function create(ctx) {
  injectCSS('plan', CSS);
  const { project, shell, platform } = ctx;
  const blank = () => ({ plans: [], active: null });
  let st = project.data('plan', blank);
  let plan = null; const sel = new Set();
  const WS = M.localeWeekStart(), MF = M.monthFirst();
  const history = new JsonHistory(() => plan, (d) => { restoreInto(plan, d); M.normalize(plan); prune(); renderAll(); }, { limit: 150 });

  /* ---------------- The controller the views talk to ---------------- */
  const P = {
    plan: () => plan, now: () => M.today(), ws: () => WS,
    visible: () => (plan ? plan.tasks.filter((t) => M.matches(plan, t, plan.filter, M.today(), WS)) : []),
    groupBy: () => (plan ? plan.group[plan.view] || 'none' : 'none'),
    hideOldDone: () => learn.pref('plan.hideOldDone', 'no') === 'yes',
    isSelected: (id) => sel.has(id), selected: () => sel,
    select, click, open: openTask, setDone, parse, quickAddMany, moveCards, moveRows, renameCol, colMenu, addCol, taskMenu, linkMenu, dayMenu, fieldMenu,
    edit, setSort, setView, newTask, setDates, shiftTasks, link, unlink, addPerson, addLabel, suggestChecklist, checklistToTasks, panelClosed: () => {},
  };
  const board = createBoard(P), list = createList(P), timeline = createTimeline(P), calendar = createCalendar(P), panel = createPanel(P);
  const VIEWS = { board, list, timeline, calendar };
  const view = () => VIEWS[plan?.view] || board;

  /* ---------------- Layout ---------------- */
  const el = h('div.plan');
  const start = h('div.pst'); const work = h('div.pw', { style: { display: 'none' } });
  const bar = h('div.pw-bar'); const sum = h('div.pw-sum'); const host = h('div.pw-view'); const bulk = h('div.pw-bulk');
  work.append(bar, sum, h('div.pw-main', host, panel.el), bulk); el.append(start, work);

  const titleInput = h('input.pw-title', { spellcheck: false, title: 'Plan name (click to rename)' });
  titleInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleInput.value = plan?.name || ''; titleInput.blur(); } });
  titleInput.addEventListener('change', () => { const v = titleInput.value.trim(); if (plan && v && v !== plan.name) edit('Rename plan', () => { plan.name = v; }); else titleInput.value = plan?.name || ''; });
  const planIcon = h('button.pw-icon', { type: 'button', title: 'Color and icon', onclick: () => iconMenu(planIcon) });
  const viewSeg = segmented({ cls: 'pw-views', value: 'board', onChange: (v) => setView({ view: v }), options: [
    { value: 'board', label: 'Board', icon: 'kanban', title: 'Board (1)' }, { value: 'list', label: 'List', icon: 'list', title: 'List (2)' },
    { value: 'timeline', label: 'Timeline', icon: 'chart-gantt', title: 'Timeline (3)' }, { value: 'calendar', label: 'Calendar', icon: 'calendar', title: 'Calendar (4)' }] });
  const search = h('input.pw-search-in', { placeholder: 'Search tasks', spellcheck: false });
  search.addEventListener('input', debounce(() => { if (!plan) return; plan.filter.q = search.value.trim(); touch(); renderView(); renderSummary(); }, 120));
  search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; if (plan) { plan.filter.q = ''; renderView(); renderSummary(); } search.blur(); } else if (e.key === 'Enter') search.blur(); });
  const filterBtn = h('button.btn.btn-sm.pw-lbl', { type: 'button', title: 'Show only some tasks', onclick: () => openFilter(filterBtn) });
  const groupBtn = h('button.btn.btn-sm.pw-lbl', { type: 'button', title: 'Group tasks by status, person, priority or label', onclick: () => openGroup(groupBtn) });
  const aiBtn = button({ icon: 'sparkles', label: 'Plan with AI', size: 'sm', cls: 'pw-lbl', onClick: () => dropdown(aiBtn, aiMenu(), { minWidth: 280 }) });
  const moreBtn = iconBtn('ellipsis', 'More', () => dropdown(moreBtn, moreMenu(), { minWidth: 260, alignRight: true }));
  const addBtn = button({ icon: 'plus', label: 'New task', variant: 'primary', size: 'sm', cls: 'pw-lbl2', title: 'New task', kbd: 'N', onClick: () => newTask() });
  bar.append(iconBtn('layout-grid', 'All plans', () => showStart()), planIcon, titleInput, viewSeg, h('span.spacer'), h('label.pw-search', icon('search', 14), search), filterBtn, groupBtn, aiBtn, moreBtn, addBtn);

  /* ---------------- Editing ---------------- */
  const touch = () => { if (plan) plan.updated = Date.now(); project.touch('plan'); };
  const renderSoon = debounce(() => { renderView(); renderSummary(); }, 250);
  function edit(label, fn, { soft = false, keepPanel = false, merge } = {}) {
    if (!plan) return undefined;
    history.checkpoint(label, { merge: merge ?? soft }); const r = fn(); touch();
    if (soft) { renderSoon(); if (!keepPanel && panel.isOpen) panel.render(); } else { prune(); renderAll(); }
    return r;
  }
  const each = (ids, fn) => { for (const id of ids) { const t = M.taskById(plan, id); if (t) { fn(t); t.updated = Date.now(); } } };
  function prune() { for (const id of [...sel]) if (!M.taskById(plan, id)) sel.delete(id); if (panel.isOpen && !M.taskById(plan, panel.id)) panel.close(); }

  function renderAll() { if (!plan) return; renderBar(); renderSummary(); renderView(); if (panel.isOpen) panel.render(); renderBulk(); }
  function renderView() { if (!plan) return; if (view().el.parentNode !== host) clear(host).append(view().el); view().render(); }
  function renderBar() {
    if (document.activeElement !== titleInput) titleInput.value = plan.name;
    clear(planIcon).append(icon(plan.icon || 'kanban', 16)); planIcon.style.background = plan.color;
    viewSeg.set(plan.view); if (document.activeElement !== search) search.value = plan.filter.q || '';
    const n = ['who', 'label', 'priority', 'due', 'hideDone'].filter((k) => plan.filter[k]).length;
    put(filterBtn, icon('funnel', 15), h('span', 'Filter'), n ? h('span.pw-badge', String(n)) : null); filterBtn.classList.toggle('active', !!n);
    const g = P.groupBy(); groupBtn.style.display = plan.view === 'calendar' ? 'none' : '';
    const showG = plan.view === 'list' ? g !== 'col' : g !== 'none' && g !== 'col' || (plan.view === 'timeline' && g === 'col');
    clear(groupBtn).append(icon('rows-3', 15), h('span', showG ? `${plan.view === 'board' ? 'Lanes' : 'Group'}: ${GROUP_NAMES[g]}` : plan.view === 'board' ? 'Swimlanes' : 'Group'));
  }
  function renderSummary() {
    const now = M.today(); const S = M.stats(plan, now, WS); const f = M.filterActive(plan.filter);
    const chip = (n, label, cls, onClick, title) => (n ? h('button.pw-chip' + (cls ? '.' + cls : ''), { type: 'button', onclick: onClick, title: title || '' }, h('b', String(n)), label) : null);
    const waiting = plan.tasks.filter((t) => !M.isDone(plan, t) && M.blockers(plan, t).length);
    put(sum,
      h('div.pw-prog', { title: `${S.pct}% done` }, h('span', { style: { width: S.pct + '%' } })),
      h('span.pw-sumtext', S.total ? `${S.done} of ${S.total} done` : 'No tasks yet'),
      chip(S.overdue, 'overdue', 'over', () => setFilter({ due: plan.filter.due === 'overdue' ? null : 'overdue' }), 'Show only overdue tasks'),
      chip(S.today, 'due today', 'today', () => setFilter({ due: plan.filter.due === 'today' ? null : 'today' }), 'Show only tasks due today'),
      chip(S.week, 'due this week', '', () => setFilter({ due: plan.filter.due === 'week' ? null : 'week' }), 'Show only tasks due this week'),
      chip(waiting.length, 'waiting on others', 'wait', () => select(waiting.map((t) => t.id)), 'Select the tasks that wait for unfinished tasks'),
      S.end ? h('span.pw-sumtext.dim', `Finishes ${M.niceDate(S.end, now)}`) : null, h('span.spacer'),
      f ? h('span.pw-filtered', icon('funnel', 13), `Showing ${P.visible().length} of ${S.total}`, h('button', { type: 'button', onclick: clearFilter }, 'Clear filter')) : null);
  }
  function renderBulk() {
    const n = sel.size; bulk.classList.toggle('show', n > 1); if (n <= 1) return; const ids = [...sel];
    const dd = (label, ic, items) => { const b = button({ icon: ic, label, size: 'sm', iconRight: 'chevron-down', onClick: () => dropdown(b, items(), { minWidth: 200 }) }); return b; };
    const allDone = ids.every((id) => M.isDone(plan, M.taskById(plan, id) || {}));
    clear(bulk).append(h('b', `${n} selected`), button({ icon: allDone ? 'circle' : 'circle-check', label: allDone ? 'Not done' : 'Mark done', size: 'sm', onClick: () => bulkDone(!allDone) }),
      dd('Status', 'circle-dot', () => plan.cols.map((c) => ({ label: c.name, onClick: () => moveCards(ids, c.id, {}, null) }))), dd('Assign', 'user', () => peopleItems(ids)),
      dd('Priority', 'flag', () => priorityItems(ids)), dd('Dates', 'calendar', () => dateItems(ids)), dd('Labels', 'tag', () => labelItems(ids)),
      button({ icon: 'trash-2', label: 'Delete', size: 'sm', onClick: () => deleteTasks(ids) }), iconBtn('x', 'Clear selection (Esc)', () => select([])));
  }

  /* ---------------- Selecting ---------------- */
  function select(ids) { sel.clear(); for (const id of ids) sel.add(id); afterSelect(); }
  function afterSelect() {
    if (!plan) return; view().markSelection?.(); renderBulk();
    // Clicking empty space keeps the details open (closing them would shift the layout under the pointer); picking several tasks closes them.
    if (panel.isOpen) { if (sel.size === 1 && panel.id !== [...sel][0]) panel.open([...sel][0]); else if (sel.size > 1) panel.close(); }
  }
  function click(id, e) {
    if (e && (e.ctrlKey || e.metaKey)) { if (sel.has(id)) sel.delete(id); else sel.add(id); afterSelect(); return; }
    if (e && e.shiftKey && sel.size) {
      const order = [...new Set([...host.querySelectorAll('[data-id]')].map((x) => x.dataset.id))]; const a = order.indexOf([...sel].pop()), b = order.indexOf(id);
      if (a >= 0 && b >= 0) { for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) sel.add(x); afterSelect(); return; }
    }
    select([id]); panel.open(id);
  }
  function openTask(id) { if (!M.taskById(plan, id)) return; sel.clear(); sel.add(id); panel.open(id); view().markSelection?.(); renderBulk(); view().scrollTo?.(id); }
  function invertSelection() { if (plan) select(P.visible().filter((t) => !sel.has(t.id)).map((t) => t.id)); }

  /* ---------------- Tasks ---------------- */
  function parse(text, skip = []) { return M.parseQuick(text, { now: M.today(), ws: WS, mFirst: MF, skip }); }
  function quickAddMany(lines, { col = null, set = null, skip = [], defaults = {} } = {}) {
    const added = [];
    edit(lines.length > 1 ? 'Add tasks' : 'Add task', () => {
      for (const line of lines) {
        const q = parse(line, skip); if (!q.title.trim()) continue;
        const t = M.newTask(plan, { title: q.title, col, due: q.due || (q.start ? null : defaults.due || null), start: q.start, time: q.time, repeat: q.repeat });
        if (t.start && (!t.due || t.due === t.start)) { t.due = t.start; t.start = null; }
        set?.(t);
        if (q.who) t.who = M.personNamed(plan, q.who).id;
        if (q.priority) t.priority = q.priority;
        if (q.labels.length) t.labels = [...new Set([...q.labels.map((n) => M.labelNamed(plan, n).id), ...t.labels])];
        if (M.isDoneCol(plan, t.col)) t.doneAt = Date.now();
        plan.tasks.push(t); added.push(t);
      }
    });
    if (added.length) learn.signal('plan.task');
    return added;
  }
  function newTask(defaults = {}) {
    if (!plan) return;
    if (plan.view === 'board') { board.openAdd(M.firstOpenCol(plan).id); return; }
    if (plan.view === 'list') { const g = P.groupBy(); list.openAdd(g === 'col' ? M.firstOpenCol(plan).id : g === 'none' ? 'all' : M.groupsOf(plan, [], g)[0]?.key || 'all'); return; }
    quickDialog(defaults);
  }
  function quickDialog(defaults = {}) {
    const inp = h('input.pq-in', { placeholder: 'Task name. Try “Call the venue fri !high @sam #event”' }); const chips = h('div.pb-chips'); let skip = [];
    let col = M.firstOpenCol(plan).id; const added = h('div.pq-added');
    const colSel = selectBox({ options: plan.cols.map((c) => ({ value: c.id, label: c.name })), value: col, onChange: (v) => { col = v; } });
    const preview = () => { const q = parse(inp.value, skip); clear(chips).append(inp.value.trim() && q.found.length ? parseChips(q, (k) => { skip.push(k); preview(); inp.focus(); }) : ''); };
    const submit = () => { const v = inp.value.trim(); if (!v) return; const [t] = quickAddMany([v], { col, skip, defaults }); inp.value = ''; skip = []; preview(); if (t) added.prepend(h('div', icon('check', 13), `Added “${t.title}”${t.due ? ' · ' + M.niceDate(t.due, M.today()) : ''}`)); inp.focus(); };
    const m = modal({ title: 'New task', icon: 'plus', width: 540, body: h('div.pq', inp, chips, h('div.pq-row', h('span.dim', 'Status'), colSel, h('span.spacer'), h('span.pb-tip', 'Enter adds it · @person #label !high, dates like “fri” or “dec 30”')), added), actions: [{ label: 'Close' }, { label: 'Add task', primary: true, onClick: () => { submit(); return false; } }] });
    inp.addEventListener('input', preview);
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); submit(); } else if (e.key === 'Escape') m.close(); });
    setTimeout(() => inp.focus(), 30);
  }
  function setDone(id, done) {
    const t = M.taskById(plan, id); if (!t) return; let r = null;
    edit(done ? 'Mark done' : 'Mark not done', () => { r = M.setDone(plan, t, done, M.today()); });
    if (r?.repeated) toast(`Done. “${t.title}” comes back ${M.niceDate(r.repeated, M.today())}.`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
    if (done && r?.changed) learn.signal('plan.done');
  }
  function bulkDone(done) { const ids = [...sel]; let n = 0; edit(done ? 'Mark done' : 'Mark not done', () => { each(ids, (t) => { if (M.setDone(plan, t, done, M.today()).changed) n++; }); }); if (done && n) learn.signal('plan.done'); }
  function moveCards(ids, colId, at = {}, group = null) {
    if (!plan.cols.some((c) => c.id === colId)) return;
    const toDone = M.isDoneCol(plan, colId); const repeated = [];
    edit('Move task', () => {
      let moving = ids.map((id) => M.taskById(plan, id)).filter(Boolean);
      // A repeating task dropped on a done column counts as done for this time and comes back with its next date.
      for (const t of moving) if (toDone && t.repeat && !M.isDone(plan, t) && (t.due || t.start)) { const r = M.setDone(plan, t, true, M.today()); if (r.repeated) repeated.push([t, r.repeated]); }
      moving = moving.filter((t) => !repeated.some(([x]) => x === t));
      const rest = M.tasksIn(plan, colId).filter((t) => !ids.includes(t.id)); let idx = rest.length;
      if (at.beforeId) { const k = rest.findIndex((t) => t.id === at.beforeId); if (k >= 0) idx = k; } else if (at.afterId) { const k = rest.findIndex((t) => t.id === at.afterId); if (k >= 0) idx = k + 1; }
      rest.splice(idx, 0, ...moving);
      for (const t of moving) { const wasDone = M.isDone(plan, t); if (t.col !== colId) t.prevCol = t.col; t.col = colId; group?.set?.(t); if (toDone && !wasDone) t.doneAt = Date.now(); else if (!toDone) t.doneAt = null; t.updated = Date.now(); }
      rest.forEach((t, i) => { t.order = i + 1; });
    });
    for (const [t, d] of repeated) toast(`Done. “${t.title}” comes back ${M.niceDate(d, M.today())}.`, { kind: 'ok' });
    if (toDone) learn.signal('plan.done');
  }
  function moveRows(ids, tg) {
    const by = P.groupBy();
    if (by === 'col') { moveCards(ids, tg.groupKey && M.colById(plan, tg.groupKey) ? tg.groupKey : M.firstOpenCol(plan).id, { beforeId: tg.beforeId, afterId: tg.afterId }, null); return; }
    const g = by === 'none' ? null : M.groupsOf(plan, [], by).find((x) => x.key === tg.groupKey); const anchor = M.taskById(plan, tg.beforeId || tg.afterId);
    edit('Move task', () => {
      each(ids, (t) => g?.set?.(t));
      if (anchor && (plan.sort?.key || 'order') === 'order') {
        const same = ids.map((id) => M.taskById(plan, id)).filter((t) => t && t.col === anchor.col); if (!same.length) return;
        const rest = M.tasksIn(plan, anchor.col).filter((t) => !ids.includes(t.id)); let k = rest.findIndex((t) => t.id === anchor.id); if (k < 0) k = rest.length; else if (!tg.beforeId) k++;
        rest.splice(k, 0, ...same); rest.forEach((t, i) => { t.order = i + 1; });
      }
    });
  }
  function setDue(t, d) {
    if (!d) { t.start = null; t.due = null; t.repeat = null; return; }
    const sp = M.spanOf(t); if (sp && t.start && t.due) { const n = M.diffDays(sp[0], sp[1]); t.due = d; t.start = M.addDays(d, -n); } else { t.due = d; if (t.start && t.start > d) t.start = null; }
  }
  function setDates(id, a, z, label = 'Dates') {
    const t = M.taskById(plan, id); if (!t) return; let moved = [];
    edit(label, () => {
      if (!a && !z) { t.start = null; t.due = null; }
      else { if (!z) z = a; if (!a || a === z || t.milestone) { t.start = null; t.due = z; } else { if (a > z) [a, z] = [z, a]; t.start = a; t.due = z; } }
      t.updated = Date.now(); if (plan.linkMove !== false) moved = M.pushDependents(plan, t);
    });
    if (moved.length) toast(`Also moved ${plural(moved.length, 'task')} that wait${moved.length === 1 ? 's' : ''} for it.`, { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function shiftTasks(ids, delta) {
    if (!delta || !ids.length) return; const moved = new Set(); const set = new Set(ids);
    edit(delta > 0 ? 'Move later' : 'Move earlier', () => {
      each(ids, (t) => { if (t.start) t.start = M.addDays(t.start, delta); if (t.due) t.due = M.addDays(t.due, delta); });
      if (plan.linkMove !== false) for (const id of ids) { const t = M.taskById(plan, id); if (t) for (const m of M.pushDependents(plan, t)) if (!set.has(m.id)) moved.add(m.id); }
    }, { merge: false });
    if (moved.size) toast(`Also moved ${plural(moved.size, 'task')} that wait${moved.size === 1 ? 's' : ''} for ${ids.length === 1 ? 'it' : 'them'}.`, { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function link(from, to) {
    const a = M.taskById(plan, from), b = M.taskById(plan, to); if (!a || !b || from === to) return;
    if (b.deps.includes(from)) { toast('Those tasks are already linked.'); return; }
    if (M.wouldLoop(plan, from, to)) { toast(`Can’t link them: “${a.title}” already waits for “${b.title}”, so they would wait for each other.`, { kind: 'warn', ms: 5000 }); return; }
    let moved = [];
    edit('Link tasks', () => { M.addDep(plan, from, to); if (plan.linkMove !== false) moved = M.pushDependents(plan, a); });
    toast(`“${b.title}” now waits for “${a.title}”.${moved.length ? ` Moved ${plural(moved.length, 'task')} so ${moved.length === 1 ? 'it starts' : 'they start'} after.` : ''}`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
    learn.signal('plan.link');
  }
  function unlink(from, to) { const b = M.taskById(plan, to); if (!b?.deps.includes(from)) return; edit('Remove link', () => { b.deps = b.deps.filter((x) => x !== from); }); }
  function deleteTasks(ids) {
    ids = ids.filter((id) => M.taskById(plan, id)); if (!ids.length) return; const name = ids.length === 1 ? `“${M.taskById(plan, ids[0]).title}”` : plural(ids.length, 'task');
    edit(ids.length === 1 ? 'Delete task' : 'Delete tasks', () => M.deleteTasks(plan, ids));
    toast(`Deleted ${name}.`, { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function duplicate(ids) {
    const copies = []; edit('Duplicate', () => { each(ids, (t) => copies.push(M.duplicateTask(plan, t))); });
    select(copies.map((t) => t.id)); if (copies.length === 1) toast(`Made a copy of “${copies[0].title.replace(/ \(copy\)$/, '')}”.`, { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  const peopleItems = (ids) => [
    ...plan.people.map((p) => ({ label: p.name, checked: ids.every((id) => M.taskById(plan, id)?.who === p.id), onClick: () => edit('Assign', () => each(ids, (t) => { t.who = p.id; })) })),
    plan.people.length ? '-' : null, { label: 'No one', icon: 'user', onClick: () => edit('Assign', () => each(ids, (t) => { t.who = null; })) },
    { label: 'Add a person…', icon: 'user-plus', onClick: () => addPerson((p) => edit('Assign', () => each(ids, (t) => { t.who = p.id; }))) }];
  const priorityItems = (ids) => [...M.PRIORITIES].reverse().map((p) => ({ label: p.name, icon: p.v ? 'flag' : 'circle-dashed', checked: ids.every((id) => M.taskById(plan, id)?.priority === p.v), onClick: () => edit('Priority', () => each(ids, (t) => { t.priority = p.v; })) }));
  const dateItems = (ids) => {
    const now = M.today(); const set = (d, label) => ({ label, hint: d ? M.niceDate(d, now) : '', onClick: () => { let moved = []; edit('Due date', () => { each(ids, (t) => { setDue(t, d); if (plan.linkMove !== false) moved = moved.concat(M.pushDependents(plan, t)); }); }); if (moved.length) toast(`Also moved ${plural(new Set(moved).size, 'task')} that wait for ${ids.length === 1 ? 'it' : 'them'}.`); } });
    return [set(now, 'Today'), set(M.addDays(now, 1), 'Tomorrow'), set(M.addDays(M.startOfWeek(now, WS), 7), 'Next week'), set(M.addDays(now, 14), 'In 2 weeks'), '-',
      { label: 'One day later', icon: 'chevron-right', onClick: () => shiftTasks(ids, 1) }, { label: 'One day earlier', icon: 'chevron-left', onClick: () => shiftTasks(ids, -1) }, { label: 'One week later', icon: 'chevrons-right', onClick: () => shiftTasks(ids, 7) }, '-', set(null, 'No date')];
  };
  const labelItems = (ids) => [
    ...plan.labels.map((l) => { const all = ids.every((id) => M.taskById(plan, id)?.labels.includes(l.id)); return { label: l.name, checked: all, onClick: () => edit('Labels', () => each(ids, (t) => { t.labels = all ? t.labels.filter((x) => x !== l.id) : [...new Set([...t.labels, l.id])]; })) }; }),
    plan.labels.length ? '-' : null, { label: 'New label…', icon: 'plus', onClick: () => addLabel((l) => edit('Labels', () => each(ids, (t) => { if (!t.labels.includes(l.id)) t.labels.push(l.id); }))) }];
  function taskMenu(e, id, anchor) {
    const t = M.taskById(plan, id); if (!t) return; if (!sel.has(id)) select([id]);
    const ids = sel.size > 1 ? [...sel] : [id]; const many = ids.length > 1; const done = M.isDone(plan, t);
    const items = [
      many ? { header: plural(ids.length, 'task') } : null,
      !many ? { label: 'Open details', icon: 'file-text', shortcut: 'Enter', onClick: () => openTask(id) } : null,
      { label: done ? 'Mark as not done' : 'Mark as done', icon: done ? 'circle' : 'circle-check', shortcut: 'Space', onClick: () => (many ? bulkDone(!done) : setDone(id, !done)) },
      { label: 'Move to', icon: 'columns-3', submenu: plan.cols.map((c) => ({ label: c.name, checked: !many && c.id === t.col, onClick: () => moveCards(ids, c.id, {}, null) })) },
      { label: 'Assign', icon: 'user', submenu: () => peopleItems(ids) }, { label: 'Priority', icon: 'flag', submenu: () => priorityItems(ids) },
      { label: 'Due date', icon: 'calendar', submenu: () => dateItems(ids) }, { label: 'Labels', icon: 'tag', submenu: () => labelItems(ids) }, '-',
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: () => duplicate(ids) },
      !many ? { label: t.milestone ? 'Not a milestone' : 'Make it a milestone', icon: 'diamond', onClick: () => edit('Milestone', () => { t.milestone = !t.milestone; if (t.milestone && t.start) { t.due ||= t.start; t.start = null; } }) } : null,
      !many ? { label: 'Suggest steps (checklist)', icon: 'sparkles', onClick: () => suggestChecklist(id) } : null,
      { label: 'Copy as text', icon: 'copy-plus', onClick: () => { copyText(ids.map((x) => M.taskById(plan, x)).filter(Boolean).map((x) => `${M.isDone(plan, x) ? '[x]' : '[ ]'} ${x.title}${x.due ? ' (due ' + M.longDate(x.due) + ')' : ''}`).join('\n')); toast('Copied.'); } }, '-',
      { label: many ? `Delete ${ids.length} tasks` : 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: () => deleteTasks(ids) }];
    if (anchor) { const r = anchor.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, items); } else if (e.type === 'contextmenu') contextMenu(e, items); else showMenu(e.clientX, e.clientY, items);
  }
  function linkMenu(e, from, to) {
    const a = M.taskById(plan, from), b = M.taskById(plan, to); if (!a || !b) return;
    contextMenu(e, [{ header: `“${b.title}” waits for “${a.title}”` }, { label: 'Remove this link', icon: 'trash-2', danger: true, onClick: () => unlink(from, to) }, '-', { label: `Open “${a.title}”`, icon: 'file-text', onClick: () => openTask(from) }, { label: `Open “${b.title}”`, icon: 'file-text', onClick: () => openTask(to) }]);
  }
  function dayMenu(e, date, add) {
    contextMenu(e, [{ header: M.longDate(date) }, { label: 'Add a task on this day', icon: 'plus', onClick: add }, { label: 'Show this week', icon: 'calendar-range', onClick: () => { setView({ calMode: 'week' }); calendar.showDate(date); } }]);
  }
  function fieldMenu(anchor, id, field) {
    const t = M.taskById(plan, id); if (!t) return;
    if (field === 'col') dropdown(anchor, plan.cols.map((c) => ({ label: c.name, checked: c.id === t.col, icon: c.done ? 'circle-check' : 'circle', onClick: () => moveCards([id], c.id, {}, null) })), { minWidth: 180 });
    else if (field === 'who') dropdown(anchor, peopleItems([id]), { minWidth: 200 });
    else if (field === 'priority') dropdown(anchor, priorityItems([id]), { minWidth: 180 });
    else if (field === 'labels') dropdown(anchor, labelItems([id]), { minWidth: 200 });
    else if (field === 'menu') taskMenu(null, id, anchor);
    else if (field === 'start' || field === 'due') {
      const inp = h('input.pp-date', { type: 'date', value: t[field] || (field === 'start' ? t.due : '') || '' }); const now = M.today();
      const apply = (v) => { pop.close(); if (field === 'due') setDates(id, t.start && v && t.start <= v ? t.start : null, v, 'Due date'); else setDates(id, v, v && t.due && t.due >= v ? t.due : v, 'Start date'); };
      inp.addEventListener('change', () => { if (inp.value) apply(inp.value); }); inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') pop.close(); });
      const q = (label, d) => h('button.pp-qd', { type: 'button', onclick: () => apply(d) }, label);
      const pop = popover(anchor, h('div.ppop', h('b', field === 'due' ? 'Due date' : 'Start date'), inp, h('div.pp-quickdates', q('Today', now), q('Tomorrow', M.addDays(now, 1)), q('Next week', M.addDays(M.startOfWeek(now, WS), 7)), t[field] ? h('button.pp-qd.clear', { type: 'button', onclick: () => { pop.close(); if (field === 'due') setDates(id, null, t.start && !t.due ? null : t.start, 'Clear date'); else setDates(id, null, t.due, 'Clear start'); } }, 'Clear') : null)), { width: 250 });
      setTimeout(() => inp.focus(), 0);
    }
  }

  /* ---------------- Columns, people, labels ---------------- */
  function renameCol(colId, nameEl) {
    const c = M.colById(plan, colId); if (!c || !nameEl) return; const inp = h('input.pb-colin', { value: c.name }); nameEl.replaceWith(inp); inp.focus(); inp.select(); let fin = false;
    const finish = (save) => { if (fin) return; fin = true; const v = inp.value.trim(); if (save && v && v !== c.name) edit('Rename column', () => { c.name = v; }); else renderView(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); }); inp.addEventListener('blur', () => finish(true));
  }
  function colMenu(e, colId) {
    const c = M.colById(plan, colId); if (!c) return; const i = plan.cols.indexOf(c);
    const items = [
      { label: 'Rename', icon: 'pencil', onClick: () => { const n = host.querySelector(`.pb-head[data-col="${colId}"] .pb-col-name`); if (n) renameCol(colId, n); else ask({ title: 'Rename column', value: c.name }).then((v) => { if (v?.trim()) edit('Rename column', () => { c.name = v.trim(); }); }); } },
      { label: 'Color', icon: 'palette', submenu: M.COL_COLORS.map((col) => ({ label: COLOR_NAMES[col] || col, checked: c.color === col, onClick: () => edit('Column color', () => { c.color = col; }) })) },
      { label: 'Tasks here count as done', checked: c.done, onClick: () => edit('Done column', () => { c.done = !c.done; for (const t of plan.tasks) if (t.col === c.id) t.doneAt = c.done ? t.doneAt || Date.now() : null; }) },
      { label: c.wip ? `Task limit: ${c.wip}…` : 'Set a task limit…', icon: 'hourglass', onClick: async () => { const v = await ask({ title: 'Task limit', label: `How many tasks “${c.name}” should hold at most (0 for no limit). Its count turns orange when there are more.`, value: String(c.wip || 0) }); if (v != null) edit('Task limit', () => { c.wip = Math.max(0, parseInt(v, 10) || 0); }); } }, '-',
      { label: 'Move left', icon: 'chevron-left', disabled: i === 0, onClick: () => edit('Move column', () => { plan.cols.splice(i, 1); plan.cols.splice(i - 1, 0, c); }) },
      { label: 'Move right', icon: 'chevron-right', disabled: i === plan.cols.length - 1, onClick: () => edit('Move column', () => { plan.cols.splice(i, 1); plan.cols.splice(i + 1, 0, c); }) },
      { label: 'Add a column after this', icon: 'plus', onClick: () => addCol(i + 1) }, '-',
      { label: 'Delete column…', icon: 'trash-2', danger: true, disabled: plan.cols.length <= 1, onClick: () => deleteColumn(c) }];
    if (e?.type === 'contextmenu') contextMenu(e, items); else { const r = (e?.currentTarget || e?.target)?.getBoundingClientRect?.(); showMenu(r ? r.left : e.clientX, r ? r.bottom + 4 : e.clientY, items); }
  }
  async function addCol(index) {
    const name = await ask({ title: 'New column', label: 'Name, like “Review” or “Waiting”', value: '' }); if (!name?.trim()) return;
    edit('Add column', () => {
      const di = plan.cols.findIndex((x) => x.done); const at = index ?? (di >= 0 && plan.cols.slice(di).every((x) => x.done) ? di : plan.cols.length);
      plan.cols.splice(at, 0, M.newCol(name.trim(), M.nextColor(plan.cols, M.COL_COLORS)));
    });
  }
  function deleteColumn(c) {
    const n = plan.tasks.filter((t) => t.col === c.id).length; const i = plan.cols.indexOf(c); const other = plan.cols[i - 1] || plan.cols[i + 1];
    if (!n) { edit('Delete column', () => M.deleteCol(plan, c.id)); return; }
    modal({ title: `Delete “${c.name}”?`, icon: 'trash-2', width: 440, body: h('div.muted', `It has ${plural(n, 'task')}. You can keep them by moving them to “${other.name}”.`), actions: [
      { label: 'Cancel' }, { label: `Delete the ${plural(n, 'task')} too`, danger: true, onClick: () => edit('Delete column', () => M.deleteCol(plan, c.id)) },
      { label: `Move to “${other.name}”`, primary: true, onClick: () => edit('Delete column', () => M.deleteCol(plan, c.id, other.id)) }] });
  }
  async function addPerson(cb) {
    const name = await ask({ title: 'Add a person', label: 'Their name. People here are just names to assign tasks to; they don’t need an account.', value: '' }); if (!name?.trim()) return;
    let p = null; edit('Add person', () => { p = M.personNamed(plan, name.trim()); }); if (p) cb?.(p);
  }
  async function addLabel(cb) {
    const name = await ask({ title: 'New label', label: 'Name, like “Urgent”, “Design” or “Client”', value: '' }); if (!name?.trim()) return;
    let l = null; edit('Add label', () => { l = M.labelNamed(plan, name.trim()); }); if (l) cb?.(l);
  }
  function peopleDialog() {
    const body = h('div.ppl');
    const row = (x, kind) => {
      const n = plan.tasks.filter((t) => (kind === 'p' ? t.who === x.id : t.labels.includes(x.id))).length;
      const name = h('input.ppl-name', { value: x.name }); name.addEventListener('keydown', (e) => e.stopPropagation());
      name.addEventListener('change', () => { if (name.value.trim()) edit(kind === 'p' ? 'Rename person' : 'Rename label', () => { x.name = name.value.trim(); }); });
      return h('div.ppl-row', colorInput({ value: x.color, title: 'Color', onChange: (v) => edit('Color', () => { x.color = v; }) }), name, h('span.dim', plural(n, 'task')),
        iconBtn('trash-2', kind === 'p' ? 'Remove this person' : 'Delete this label', () => { edit(kind === 'p' ? 'Remove person' : 'Delete label', () => { if (kind === 'p') { plan.people = plan.people.filter((y) => y !== x); for (const t of plan.tasks) if (t.who === x.id) t.who = null; } else { plan.labels = plan.labels.filter((y) => y !== x); for (const t of plan.tasks) t.labels = t.labels.filter((y) => y !== x.id); } }); draw(); }));
    };
    const draw = () => clear(body).append(
      h('div.ppl-sec', h('b', 'People'), h('div.ppl-hint', 'Names you can assign tasks to. Type @name when adding a task to assign it.'), ...plan.people.map((p) => row(p, 'p')), button({ icon: 'user-plus', label: 'Add a person', size: 'sm', onClick: () => addPerson(() => draw()) })),
      h('div.ppl-sec', h('b', 'Labels'), h('div.ppl-hint', 'Type #label when adding a task to label it.'), ...plan.labels.map((l) => row(l, 'l')), button({ icon: 'plus', label: 'Add a label', size: 'sm', onClick: () => addLabel(() => draw()) })));
    draw(); modal({ title: 'People and labels', icon: 'users', width: 480, body, actions: [{ label: 'Done', primary: true }] });
  }
  function iconMenu(anchor) {
    dropdown(anchor, [{ label: 'Color', icon: 'palette', submenu: M.PALETTE.map((c) => ({ label: COLOR_NAMES[c] || c, checked: plan.color === c, onClick: () => edit('Plan color', () => { plan.color = c; }) })) },
      { label: 'Icon', icon: plan.icon || 'kanban', submenu: PLAN_ICONS.map((ic) => ({ label: cap(ic.replace(/-/g, ' ')), icon: ic, checked: plan.icon === ic, onClick: () => edit('Plan icon', () => { plan.icon = ic; }) })), subWidth: 200 }], { minWidth: 180 });
  }

  /* ---------------- View settings (not undoable: they don't change the plan's content) ---------------- */
  function setView(patch, quiet = false) {
    if (!plan) return; Object.assign(plan, patch); touch();
    if (patch.view) { if (!VIEW_IDS.includes(plan.view)) plan.view = 'board'; learn.signal('plan.view.' + plan.view); }
    if (!quiet) { renderBar(); renderView(); }
  }
  function setGroup(g) { plan.group[plan.view] = g; touch(); renderBar(); renderView(); }
  function setSort(key) { const s = plan.sort || { key: 'order', dir: 1 }; plan.sort = s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : { key: 'order', dir: 1 }; touch(); renderView(); }
  function setFilter(p) { Object.assign(plan.filter, p); touch(); renderBar(); renderSummary(); renderView(); }
  function clearFilter() { plan.filter = { q: '', who: null, label: null, priority: 0, due: null, hideDone: false }; search.value = ''; touch(); renderAll(); }
  function openFilter(anchor) {
    const f = plan.filter; const row = (label, ctl) => h('div.ppop-row', h('span', label), ctl);
    const pop = popover(anchor, h('div.ppop', h('b', 'Show tasks'),
      row('Assignee', selectBox({ options: [{ value: '', label: 'Anyone' }, { value: 'none', label: 'No one' }, ...plan.people.map((p) => ({ value: p.id, label: p.name }))], value: f.who || '', onChange: (v) => setFilter({ who: v || null }) })),
      row('Label', selectBox({ options: [{ value: '', label: 'Any label' }, ...plan.labels.map((l) => ({ value: l.id, label: l.name }))], value: f.label || '', onChange: (v) => setFilter({ label: v || null }) })),
      row('Priority', selectBox({ options: [{ value: '0', label: 'Any priority' }, { value: '4', label: 'Urgent' }, { value: '3', label: 'High or more' }, { value: '2', label: 'Medium or more' }, { value: '1', label: 'Low or more' }], value: String(f.priority || 0), onChange: (v) => setFilter({ priority: +v }) })),
      row('Due', selectBox({ options: [{ value: '', label: 'Any time' }, { value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'week', label: 'Due this week' }, { value: 'none', label: 'No due date' }], value: f.due || '', onChange: (v) => setFilter({ due: v || null }) })),
      toggle({ value: !!f.hideDone, label: 'Hide finished tasks', onChange: (v) => setFilter({ hideDone: v }) }),
      h('div.ppop-foot', button({ label: 'Clear all', size: 'sm', variant: 'ghost', onClick: () => { clearFilter(); pop.close(); } }))), { width: 300 });
  }
  function openGroup(anchor) {
    const v = plan.view; const cur = P.groupBy();
    const opts = v === 'board' ? [['none', 'No swimlanes'], ['who', 'Assignee'], ['priority', 'Priority'], ['label', 'Label']] : v === 'list' ? [['col', 'Status'], ['who', 'Assignee'], ['priority', 'Priority'], ['label', 'Label'], ['none', 'No groups']] : [['none', 'No groups'], ['col', 'Status'], ['who', 'Assignee'], ['priority', 'Priority'], ['label', 'Label']];
    dropdown(anchor, [{ header: v === 'board' ? 'Swimlanes by' : 'Group by' }, ...opts.map(([k, label]) => ({ label, checked: cur === k || (v === 'board' && k === 'none' && cur === 'col'), onClick: () => setGroup(k) }))], { minWidth: 200 });
  }

  /* ---------------- Plans ---------------- */
  function persistActive(id) { if (st.active !== id) { st.active = id; project.touch('plan'); } }
  function openPlan(id) {
    const p = st.plans.find((x) => x.id === id); if (!p) { showStart(); return; }
    plan = M.normalize(p); persistActive(p.id); sel.clear(); if (panel.isOpen) panel.close(); history.clear();
    start.style.display = 'none'; work.style.display = ''; renderAll();
  }
  function showStart() {
    plan = null; sel.clear(); if (panel.isOpen) panel.close(); history.clear(); persistActive(null);
    work.style.display = 'none'; start.style.display = ''; drawStart();
  }
  function addPlan(p) { st.plans.unshift(p); project.touch('plan'); openPlan(p.id); return p; }
  function newFromTemplate(t) { const p = addPlan(M.fromTemplate(t, M.today())); learn.signal('plan.template'); if (t.id !== 'blank') toast(`“${t.name}” is ready. The tasks are examples: rename, move or delete them.`, { ms: 5000 }); return p; }
  function clonePlan(p) {
    const c = JSON.parse(JSON.stringify(p)); c.id = M.uid('pl'); c.name = p.name + ' (copy)'; c.created = c.updated = Date.now();
    const map = new Map(c.tasks.map((t) => [t.id, M.uid('tk')])); for (const t of c.tasks) { t.id = map.get(t.id); t.deps = t.deps.map((d) => map.get(d)).filter(Boolean); }
    return c;
  }
  async function deletePlan(p) {
    if (!p) return; const ok = await confirmDialog({ title: `Delete “${p.name}”?`, message: `Its ${plural(p.tasks.length, 'task')} go with it.`, okLabel: 'Delete plan', danger: true }); if (!ok) return;
    const i = st.plans.indexOf(p); st.plans.splice(i, 1); project.touch('plan'); if (plan === p) showStart(); else drawStart();
    toast(`Deleted “${p.name}”.`, { action: { label: 'Undo', onClick: () => { st.plans.splice(i, 0, p); project.touch('plan'); openPlan(p.id); } } });
  }
  function drawStart() {
    const goalIn = h('input.pst-goal-in', { placeholder: 'What do you want to plan? For example “Launch party on March 5”', spellcheck: true });
    const go = () => { const v = goalIn.value.trim(); if (v) breakdown(v, { mk: true }); else goalIn.focus(); };
    goalIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    const tpl = (t) => h('button.pst-tpl', { type: 'button', onclick: () => newFromTemplate(t) },
      h('div.pst-tpl-top', { style: { '--c': t.color } }, icon(t.icon, 22), h('div.pst-mini', ...t.cols.slice(0, 5).map((c, i) => h('i', { style: { background: c[1] || M.COL_COLORS[i], height: [30, 22, 26, 16, 20][i] + 'px' } })))),
      h('b.pst-tpl-name', t.name), h('span.pst-tpl-desc', t.desc));
    const imp = button({ label: 'Import tasks from a file', icon: 'upload', size: 'sm', variant: 'ghost', title: 'A spreadsheet saved as CSV, a calendar file (.ics) or a text list', onClick: () => importFile() });
    clear(start).append(h('div.pst-in',
      h('div.pst-hero', h('div.pst-logo', icon('kanban', 26)), h('div', h('h1', 'Enterprise Plan'), h('p', 'Plan projects, events, sprints or just your week, on a board, a list, a timeline or a calendar.'))),
      h('div.pst-goal', icon('wand-sparkles', 18), goalIn, button({ label: 'Make a plan', icon: 'sparkles', variant: 'primary', onClick: go })),
      h('div.pst-goalhint', ai.hasAny('chat') ? 'Your AI model suggests the tasks and dates. You check everything before it’s added.' : 'Suggests tasks and dates for common goals (no AI model needed). You check everything before it’s added.'),
      st.plans.length ? h('div.pst-sec', h('div.pst-sech', h('h2', 'Your plans'), h('span.spacer'), imp), h('div.pst-plans', ...st.plans.map(planCard))) : null,
      h('div.pst-sec', h('div.pst-sech', h('h2', 'Start from a template'), h('span.spacer'), st.plans.length ? null : imp), h('div.pst-tpls', ...M.TEMPLATES.map(tpl)))));
  }
  function planCard(p) {
    const S = M.stats(M.normalize(p), M.today(), WS);
    return h('button.pst-plan', { type: 'button', onclick: () => openPlan(p.id), oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', icon: 'kanban', onClick: () => openPlan(p.id) },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename plan', value: p.name }); if (v?.trim()) { p.name = v.trim(); project.touch('plan'); drawStart(); } } },
      { label: 'Make a copy', icon: 'copy', onClick: () => { st.plans.unshift(clonePlan(p)); project.touch('plan'); drawStart(); } }, '-',
      { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deletePlan(p) }]) },
    h('div.pst-plan-ic', { style: { background: p.color } }, icon(p.icon || 'kanban', 18)),
    h('div.pst-plan-main', h('b', p.name), h('div.pw-prog', h('span', { style: { width: S.pct + '%' } })), h('span.dim', `${S.done} of ${S.total} done${S.overdue ? ` · ${S.overdue} overdue` : ''} · ${fmtDate(p.updated)}`)));
  }
  function copyPlan() { if (plan) { addPlan(clonePlan(plan)); toast('Made a copy of the plan.'); } }

  /* ---------------- Files ---------------- */
  async function importFile(files) {
    const fs = files || await pickFiles({ accept: '.csv,.tsv,.txt,.md,.ics,text/csv,text/calendar,text/plain', multiple: false }); const f = fs?.[0]; if (!f) return;
    const text = await f.text(); const base = f.name.replace(/\.[^.]+$/, '') || 'Imported tasks'; const isICS = /\.ics$/i.test(f.name) || /BEGIN:VCALENDAR/.test(text.slice(0, 200));
    const isTable = !isICS && (/\.(csv|tsv)$/i.test(f.name) || /^[^\n]*[,\t][^\n]*\n/.test(text) && /title|task|name|status|due/i.test(text.split('\n')[0]));
    if (!plan) addPlan(M.newPlan(cap(base), { color: M.PALETTE[st.plans.length % M.PALETTE.length] }));
    let n = 0;
    if (isTable) edit('Import tasks', () => { n = M.importRows(plan, M.parseCSV(text), M.today()); });
    else {
      const items = isICS ? M.icsToTasks(text) : M.linesToTasks(text).map((x) => ({ title: x.title, done: x.done }));
      edit('Import tasks', () => { for (const x of items) { const t = M.newTask(plan, { title: x.title, start: x.start, due: x.due, time: x.time, notes: x.notes || '' }); plan.tasks.push(t); if (x.done) M.setDone(plan, t, true); n++; } });
    }
    if (n) toast(`Added ${plural(n, 'task')} from “${f.name}”.`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
    else toast(isTable ? 'No tasks found. The first row should name the columns, like Title, Status, Assignee, Due.' : 'No tasks found in that file.', { kind: 'warn', ms: 6000 });
  }
  const exportCSV = () => { platform.download(new Blob(['\ufeff' + M.toCSV(plan)], { type: 'text/csv' }), safeName(plan.name) + '.csv'); };
  const exportICS = () => {
    const n = plan.tasks.filter((t) => M.spanOf(t)).length; if (!n) { toast('No tasks have dates yet, so there is nothing to put on a calendar.', { kind: 'warn' }); return; }
    platform.download(new Blob([M.toICS(plan)], { type: 'text/calendar' }), safeName(plan.name) + '.ics'); toast(`Saved ${plural(n, 'dated task')}. Open the file to add them to your calendar app.`, { ms: 5000 });
  };

  /* ---------------- AI helpers (they suggest; you choose) ---------------- */
  const aiMenu = () => [
    { label: 'Break a goal into tasks…', icon: 'wand-sparkles', onClick: () => goalDialog('', { mk: !plan }) },
    { label: 'What should I work on next?', icon: 'target', disabled: !plan, onClick: whatNext },
    { label: 'Write a status update', icon: 'file-text', disabled: !plan, onClick: statusUpdate },
    { label: 'Check the schedule for problems', icon: 'alarm-clock', disabled: !plan, onClick: findProblems },
    { label: 'Give dates to tasks without them', icon: 'calendar-plus', disabled: !plan, onClick: autoScheduleAll },
    { label: 'Suggest steps for the selected task', icon: 'list-checks', disabled: sel.size !== 1, onClick: () => suggestChecklist([...sel][0]) }];
  const moreMenu = () => [
    { label: 'People and labels…', icon: 'users', onClick: peopleDialog }, { label: 'Add a column…', icon: 'columns-3', onClick: () => addCol() }, '-',
    { label: 'Import tasks from a file…', icon: 'upload', onClick: () => importFile() }, { label: 'Download as a spreadsheet (CSV)', icon: 'download', onClick: exportCSV },
    { label: 'Download calendar file (.ics)', icon: 'calendar-sync', onClick: exportICS },
    { label: 'Send to', icon: 'share', submenu: () => sendTargets().map((s) => ({ label: s.label, onClick: s.run })) }, '-',
    { label: 'Make a copy of this plan', icon: 'copy', onClick: copyPlan }, { label: 'Delete this plan…', icon: 'trash-2', danger: true, onClick: () => deletePlan(plan) }];
  const aiNote = () => (ai.hasAny('chat') ? 'Uses your AI model.' : 'Works without an AI model, from built-in steps for common goals. Add a model in Settings for steps written for your exact goal.');
  function goalDialog(text = '', { mk = !plan } = {}) {
    const inp = h('input.pgoal-in', { value: text, placeholder: 'For example “Launch our new website by March 1”' });
    const m = modal({ title: 'Break a goal into tasks', icon: 'wand-sparkles', width: 540, body: h('div.pgoal', h('div.muted', 'Describe what you want to get done, with a deadline if there is one. You’ll see the suggested tasks and dates first and choose what to add.'), inp, h('div.dim', aiNote())),
      actions: [{ label: 'Cancel' }, { label: 'Suggest tasks', primary: true, icon: 'sparkles', onClick: () => { const v = inp.value.trim(); if (!v) return false; breakdown(v, { mk }); return true; } }] });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && inp.value.trim()) { const v = inp.value.trim(); m.close(); breakdown(v, { mk }); } });
    setTimeout(() => inp.focus(), 30);
  }
  async function breakdown(text, { mk = !plan } = {}) {
    const now = M.today(); const { goal, deadline } = AI.readGoal(text, now, WS); let steps = null, source = 'local', note = '';
    if (ai.hasAny('chat')) {
      const pr = progress({ title: `Planning “${goal}”…` });
      try { const out = await ai.complete(AI.breakdownPrompt(goal, { deadline, now, plan: mk ? null : plan }), { temperature: 0.4, maxTokens: 1400, signal: pr.signal }); if (pr.cancelled) return; steps = AI.parseBreakdown(out); if (steps) source = 'ai'; else note = 'The AI’s answer couldn’t be read, so these are built-in steps.'; }
      catch (e) { if (pr.cancelled) return; note = `The AI model didn’t answer (${String(e?.message || e).slice(0, 120)}), so these are built-in steps.`; }
      finally { pr.close(); }
    }
    if (!steps) steps = AI.breakdownLocal(goal);
    reviewSteps({ text, goal, deadline, steps, source, note, mk });
  }
  function reviewSteps({ text, goal, deadline, steps, source, note, mk }) {
    const now = M.today(); let dl = deadline; let linkOrder = true; const rows = steps.map((s) => ({ ...s, on: true }));
    const listEl = h('div.prv-list'); const warn = h('div.prv-warn'); const addLabel = h('span');
    const pruneRows = () => {
      const keep = rows.map((r, i) => (r.on && r.title.trim() ? i : -1)).filter((i) => i >= 0); const map = new Map(keep.map((i, k) => [i, k]));
      const depsOf = (i, seen = new Set()) => rows[i].after.flatMap((j) => { if (seen.has(j)) return []; seen.add(j); return map.has(j) ? [map.get(j)] : depsOf(j, seen); });
      return { keep, steps: keep.map((i) => ({ ...rows[i], title: rows[i].title.trim(), after: [...new Set(depsOf(i))] })) };
    };
    const draw = () => {
      const { keep, steps: chosen } = pruneRows(); const sched = AI.scheduleSteps(chosen, now, dl); const dateOf = new Map(keep.map((i, k) => [i, sched[k]]));
      clear(listEl).append(...rows.map((r, i) => {
        const s = dateOf.get(i); const cb = h('input', { type: 'checkbox', checked: r.on, title: 'Include this task' }); cb.addEventListener('change', () => { r.on = cb.checked; draw(); });
        const inp = h('input.prv-title', { value: r.title }); inp.addEventListener('input', () => { r.title = inp.value; }); inp.addEventListener('change', draw); inp.addEventListener('keydown', (e) => e.stopPropagation());
        return h('div.prv-row' + (r.on ? '' : '.off'), cb, h('span.prv-ms', { title: r.milestone ? 'Milestone' : '' }, r.milestone ? icon('diamond', 12) : null), inp, h('span.prv-date', s ? (s.start ? `${M.niceDate(s.start, now)} – ${M.niceDate(s.due, now)}` : M.niceDate(s.due, now)) : '—'));
      }));
      const late = AI.lateSteps(sched, dl); warn.textContent = late.length ? `Tight: ${plural(late.length, 'step')} still end${late.length === 1 ? 's' : ''} after the deadline. You can add them anyway and adjust.` : '';
      addLabel.textContent = `Add ${plural(chosen.length, 'task')}`;
    };
    const dlIn = h('input.pp-date', { type: 'date', value: dl || '' }); dlIn.addEventListener('change', () => { dl = dlIn.value || null; draw(); }); dlIn.addEventListener('keydown', (e) => e.stopPropagation());
    const by = source === 'ai' ? 'Suggested by your AI model.' : 'Built-in steps for this kind of goal.';
    const body = h('div.prv', h('div.prv-top', h('b', cap(goal)), h('span.spacer'), h('label.prv-dl', 'Deadline', dlIn)),
      h('div.dim', `${by} ${note} Edit, untick or rename anything; nothing is added until you click Add.`.replace(/\s+/g, ' ')),
      toggle({ value: true, label: 'Link the steps in order (each waits for the one before)', onChange: (v) => { linkOrder = v; } }), listEl, warn);
    draw();
    const accept = () => {
      const chosen = AI.scheduleSteps(pruneRows().steps, now, dl); if (!chosen.length) return false;
      if (mk) addPlan(Object.assign(M.newPlan(cap(goal), { color: M.PALETTE[st.plans.length % M.PALETTE.length], icon: 'target' }), { view: 'timeline' }));
      const ids = [];
      edit('Add suggested tasks', () => {
        for (const s of chosen) { const t = M.newTask(plan, { title: s.title, start: s.start, due: s.due, milestone: s.milestone, checklist: (s.checklist || []).map((c) => ({ id: M.uid('ck'), text: c, done: false })) }); plan.tasks.push(t); ids.push(t.id); }
        if (linkOrder) chosen.forEach((s, k) => { for (const j of s.after) if (ids[j]) M.addDep(plan, ids[j], ids[k]); });
      });
      toast(`Added ${plural(ids.length, 'task')}. Change anything you like.`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
      learn.signal('plan.breakdown'); return true;
    };
    modal({ title: 'Suggested tasks', icon: 'wand-sparkles', width: 620, body, actions: [{ label: 'Cancel' }, source === 'ai' ? { label: 'Try again', icon: 'repeat', onClick: () => { breakdown(text, { mk }); } } : null, { label: addLabel, primary: true, onClick: accept }].filter(Boolean) });
  }
  function whatNext() {
    const now = M.today(); const top = M.upNext(plan, now, 6);
    const why = (t) => {
      const r = []; if (t.due) { const d = M.diffDays(now, t.due); r.push(d < 0 ? `overdue by ${plural(-d, 'day')}` : d === 0 ? 'due today' : d === 1 ? 'due tomorrow' : d <= 7 ? `due ${M.niceDate(t.due, now)}` : ''); }
      if (t.priority >= 3) r.push(M.PRIORITIES[t.priority].name.toLowerCase() + ' priority'); if (plan.cols.findIndex((c) => c.id === t.col) > 0) r.push('already started');
      const w = M.dependents(plan, t).filter((d) => !M.isDone(plan, d)).length; if (w) r.push(`${plural(w, 'task')} wait${w === 1 ? 's' : ''} for it`); if (M.blockers(plan, t).length) r.push('still waiting on other tasks');
      return r.filter(Boolean).join(' · ') || 'next in line';
    };
    const m = modal({ title: 'What to work on next', icon: 'target', width: 500, body: top.length
      ? h('div.pnext', h('div.muted', 'Ranked by due date, priority, what’s already started and what other tasks are waiting for. You decide.'), ...top.map((t, i) => h('button.pnext-row', { type: 'button', onclick: () => { m.close(); openTask(t.id); } }, h('span.pnext-n', String(i + 1)), h('span.pnext-main', h('b', t.title), h('span.dim', why(t))), icon('chevron-right', 14))))
      : h('div.muted', 'Nothing left to do in this plan. Well done!'), actions: [{ label: 'Close', primary: true }] });
    learn.signal('plan.next');
  }
  async function statusUpdate() {
    const now = M.today(); let md = M.reportMarkdown(plan, now, WS); let by = 'Written from your plan (no AI needed).';
    if (ai.hasAny('chat')) {
      const pr = progress({ title: 'Writing a status update…' });
      try { const out = (await ai.complete(AI.statusPrompt(plan, now, WS), { temperature: 0.4, maxTokens: 700, signal: pr.signal })).trim(); if (out.length > 40) { md = out; by = 'Written by your AI model from the plan. Check it before you share it.'; } } catch { /* keep the plain report */ } finally { pr.close(); }
    }
    modal({ title: 'Status update', icon: 'file-text', width: 620, body: h('div.pstat', h('div.dim', by), h('div.pstat-md', renderMarkdown(md))), actions: [
      { label: 'Copy', icon: 'copy', onClick: () => { copyText(md); toast('Copied.'); return false; } }, { label: 'Open in Writings', icon: 'feather', onClick: () => shell.send('writings', { kind: 'markdown', markdown: md, title: plan.name + ' status update' }) }, { label: 'Close', primary: true }] });
    learn.signal('plan.status');
  }
  function findProblems() {
    const now = M.today(); const probs = M.problems(plan, now); const ICON = { overdue: 'alarm-clock', order: 'arrow-down-wide-narrow', wip: 'columns-3', load: 'users' };
    const fixOrder = (id) => { const t = M.taskById(plan, id); edit('Fix dates', () => { for (const d of t.deps) { const x = M.taskById(plan, d); if (x && !M.isDone(plan, x)) M.pushDependents(plan, x); } }); };
    const toToday = (id) => { const t = M.taskById(plan, id); const sp = M.spanOf(t); if (sp) shiftTasks([id], M.diffDays(t.due || sp[1], now)); };
    const m = modal({ title: 'Schedule check', icon: 'alarm-clock', width: 600, body: probs.length
      ? h('div.pfx', ...probs.map((p) => h('div.pfx-row', icon(ICON[p.kind], 15), h('span', p.text), h('span.spacer'),
        p.kind === 'order' ? button({ label: 'Fix dates', size: 'sm', title: 'Move it (and what waits for it) to start after what it waits for', onClick: () => { fixOrder(p.task); m.close(); findProblems(); } }) : null,
        p.kind === 'overdue' ? button({ label: 'Move to today', size: 'sm', onClick: () => { toToday(p.task); m.close(); findProblems(); } }) : null,
        p.task ? button({ label: 'Show', size: 'sm', variant: 'ghost', onClick: () => { m.close(); openTask(p.task); } }) : null)))
      : h('div.muted', 'All good: nothing is overdue, linked tasks are in order, and nobody has too much on one day.'), actions: [{ label: 'Close', primary: true }] });
    learn.signal('plan.check');
  }
  function autoScheduleAll() {
    const ids = plan.tasks.filter((t) => !M.spanOf(t) && !M.isDone(plan, t)).map((t) => t.id); if (!ids.length) { toast('Every open task already has a date.'); return; }
    let n = 0; edit('Give dates', () => { n = M.autoSchedule(plan, ids, M.today()).length; });
    toast(`Gave dates to ${plural(n, 'task')}: one day each, in the order they wait for each other, one at a time per person. Drag them to adjust.`, { kind: 'ok', ms: 7000, action: { label: 'Undo', onClick: () => history.undo() } });
  }
  async function suggestChecklist(id) {
    const t = M.taskById(plan, id); if (!t) return; let items = null; let by = 'Built-in steps. Add an AI model in Settings for steps written for this exact task.';
    if (ai.hasAny('chat')) { const pr = progress({ title: 'Thinking of steps…' }); try { items = AI.parseList(await ai.complete(AI.checklistPrompt(t, plan), { temperature: 0.4, maxTokens: 400, signal: pr.signal })); if (items?.length) by = 'Suggested by your AI model.'; } catch { items = null; } finally { pr.close(); } }
    if (!items?.length) items = AI.checklistLocal(t.title);
    const rows = items.map((x) => ({ text: x, on: true }));
    modal({ title: `Steps for “${t.title}”`, icon: 'list-checks', width: 480, body: h('div.prv', h('div.dim', by + ' Untick or edit anything.'), h('div.prv-list', ...rows.map((r) => {
      const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => { r.on = cb.checked; });
      const inp = h('input.prv-title', { value: r.text }); inp.addEventListener('input', () => { r.text = inp.value; }); inp.addEventListener('keydown', (e) => e.stopPropagation());
      return h('div.prv-row', cb, inp);
    }))), actions: [{ label: 'Cancel' }, { label: 'Add to checklist', primary: true, onClick: () => { const add = rows.filter((r) => r.on && r.text.trim()); if (!add.length) return true; edit('Add checklist', () => { for (const r of add) t.checklist.push({ id: M.uid('ck'), text: r.text.trim(), done: false }); }); openTask(t.id); return true; } }] });
    learn.signal('plan.steps');
  }
  async function checklistToTasks(id) {
    const t = M.taskById(plan, id); if (!t?.checklist.length) return;
    const ok = await confirmDialog({ title: 'Make tasks from the checklist?', message: `Each of the ${plural(t.checklist.length, 'item')} becomes its own task in “${M.colById(plan, t.col)?.name}”, with the same assignee and labels. The checklist is then emptied.`, okLabel: 'Make tasks' }); if (!ok) return;
    const n = t.checklist.length;
    edit('Checklist to tasks', () => { for (const c of t.checklist) { const x = M.newTask(plan, { title: c.text, col: c.done ? M.firstDoneCol(plan)?.id || t.col : t.col, who: t.who, labels: [...t.labels], due: t.due, priority: t.priority }); plan.tasks.push(x); } t.checklist = []; });
    toast(`Made ${plural(n, 'task')}.`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function outlineSlides() {
    const now = M.today(); const S = M.stats(plan, now, WS); const open = plan.tasks.filter((t) => !M.isDone(plan, t)); const ws = M.startOfWeek(now, WS);
    const slides = [{ title: plan.name, bullets: [`Status on ${M.longDate(now)}`, `${S.done} of ${S.total} tasks done (${S.pct}%)`, S.overdue ? `${plural(S.overdue, 'task')} overdue` : 'Nothing overdue'] }];
    const doneWeek = plan.tasks.filter((t) => M.isDone(plan, t) && t.doneAt && M.fmtD(new Date(t.doneAt)) >= ws); if (doneWeek.length) slides.push({ title: 'Done this week', bullets: doneWeek.slice(0, 6).map((t) => t.title) });
    const doing = open.filter((t) => plan.cols.findIndex((c) => c.id === t.col) > 0); if (doing.length) slides.push({ title: 'In progress', bullets: doing.slice(0, 6).map((t) => t.title + (t.who ? ` (${M.personById(plan, t.who)?.name})` : '')) });
    const next = M.upNext(plan, now, 6).filter((t) => !doing.includes(t)); if (next.length) slides.push({ title: 'Up next', bullets: next.map((t) => t.title + (t.due ? ` · ${M.niceDate(t.due, now)}` : '')) });
    const ms = open.filter((t) => t.milestone && t.due).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6); if (ms.length) slides.push({ title: 'Milestones', bullets: ms.map((t) => `${M.niceDate(t.due, now)}: ${t.title}`) });
    const risks = M.problems(plan, now).slice(0, 6).map((p) => p.text); if (risks.length) slides.push({ title: 'Risks', bullets: risks });
    return slides;
  }
  const sendTargets = () => (plan ? [
    { app: 'writings', label: 'Write a status update in Writings', run: () => shell.send('writings', { kind: 'markdown', markdown: M.reportMarkdown(plan, M.today(), WS), title: plan.name + ' status update' }) },
    { app: 'sheets', label: 'Put the tasks in a spreadsheet', run: () => shell.send('sheets', { kind: 'table', name: plan.name, rows: M.tableRows(plan, P.visible()) }) },
    { app: 'presents', label: 'Make status slides', run: () => shell.send('presents', { kind: 'outline', title: plan.name, slides: outlineSlides() }) }] : []);

  /* ---------------- Tools for the AI assistant ---------------- */
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.title || a.name || a.task || a.id || (Array.isArray(a.tasks) ? plural(a.tasks.length, 'task') : '') });
  const needPlan = (name) => { if (!plan) addPlan(M.newPlan(name || 'My plan')); };
  const findTask = (ref) => { if (!plan || ref == null) return null; const s = String(ref).trim(), low = s.toLowerCase(); return M.taskById(plan, s) || plan.tasks.find((t) => t.title.toLowerCase() === low) || plan.tasks.find((t) => t.title.toLowerCase().includes(low)) || null; };
  const findCol = (name) => { if (!name) return null; const s = String(name).toLowerCase().trim(); return plan.cols.find((c) => c.id === name || c.name.toLowerCase() === s) || plan.cols.find((c) => c.name.toLowerCase().includes(s)) || (/done|complete|finish/.test(s) ? M.firstDoneCol(plan) : null); };
  const dateArg = (v) => { if (!v) return null; const s = String(v).trim(); return M.isDate(s) ? s : M.parseDatePhrase(s, M.today(), WS, MF); };
  const priArg = (v) => { if (v == null) return null; const s = String(v).toLowerCase(); const k = M.PRIORITIES.findIndex((p) => p.name.toLowerCase() === s || p.short.toLowerCase() === s); return k >= 0 ? k : /^[0-4]$/.test(s) ? +s : null; };
  const taskOut = (t) => ({ id: t.id, title: t.title, status: M.colById(plan, t.col)?.name, done: M.isDone(plan, t), assignee: M.personById(plan, t.who)?.name || null, priority: M.PRIORITIES[t.priority].name, start: t.start, due: t.due, milestone: t.milestone || undefined, labels: t.labels.map((id) => M.labelById(plan, id)?.name).filter(Boolean), waits_for: t.deps.length ? t.deps : undefined, checklist: t.checklist.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : undefined });
  function applyFields(t, a) {
    if (a.title) t.title = String(a.title).trim().slice(0, 200);
    if (a.assignee !== undefined) t.who = a.assignee ? M.personNamed(plan, String(a.assignee)).id : null;
    const pr = priArg(a.priority); if (pr != null) t.priority = pr;
    if (a.start !== undefined) t.start = dateArg(a.start); if (a.due !== undefined) t.due = dateArg(a.due);
    if (t.start && !t.due) t.due = t.start; if (t.start && t.due && t.start > t.due) [t.start, t.due] = [t.due, t.start]; if (t.start === t.due) t.start = null;
    if (Array.isArray(a.labels)) t.labels = a.labels.map((n) => M.labelNamed(plan, String(n)).id);
    if (a.notes != null) t.notes = String(a.notes); if (a.milestone != null) { t.milestone = !!a.milestone; if (t.milestone && t.start) t.start = null; }
    if (Array.isArray(a.checklist)) t.checklist = a.checklist.map((c) => ({ id: M.uid('ck'), text: String(c), done: false }));
    t.updated = Date.now();
  }
  const aiTools = () => [
    T('list_tasks', 'List tasks', 'List the tasks in the open plan with ids, status, assignee, dates and links. filter: all (default), open, done, overdue, this_week.', { filter: { type: 'string', enum: ['all', 'open', 'done', 'overdue', 'this_week'] } }, async (a) => {
      if (!plan) return { error: 'No plan is open. Use create_plan first.' }; const now = M.today(); const we = M.addDays(M.startOfWeek(now, WS), 6);
      const pick = { open: (t) => !M.isDone(plan, t), done: (t) => M.isDone(plan, t), overdue: (t) => !M.isDone(plan, t) && t.due && t.due < now, this_week: (t) => !M.isDone(plan, t) && t.due && t.due >= now && t.due <= we }[a.filter] || (() => true);
      return { plan: plan.name, today: now, columns: plan.cols.map((c) => c.name), tasks: M.sortTasks(plan.tasks.filter(pick), 'col', 1, plan).slice(0, 150).map(taskOut) };
    }, [], false),
    T('add_tasks', 'Add tasks', 'Add tasks to the open plan (a new plan is made if none is open). Dates: YYYY-MM-DD or words like "friday", "next week", "dec 30". status = column name (default: the first). depends_on = titles or ids of tasks (existing ones, or earlier ones in this same list) that must finish first. priority: none, low, medium, high, urgent.', {
      tasks: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, status: { type: 'string' }, assignee: { type: 'string' }, priority: { type: 'string' }, start: { type: 'string' }, due: { type: 'string' }, labels: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' }, checklist: { type: 'array', items: { type: 'string' } }, milestone: { type: 'boolean' }, depends_on: { type: 'array', items: { type: 'string' } } }, required: ['title'] } },
    }, async (a) => {
      const list = (Array.isArray(a.tasks) ? a.tasks : []).filter((x) => x && x.title); if (!list.length) return { error: 'Give at least one task with a title.' }; needPlan();
      const made = [];
      edit('AI added tasks', () => {
        for (const x of list.slice(0, 100)) { const t = M.newTask(plan, { title: String(x.title), col: findCol(x.status)?.id }); applyFields(t, { ...x, title: null }); if (M.isDoneCol(plan, t.col)) t.doneAt = Date.now(); plan.tasks.push(t); made.push([t, x]); }
        for (const [t, x] of made) for (const ref of x.depends_on || []) { const s = String(ref).toLowerCase(); const d = made.find(([y]) => y.title.toLowerCase() === s)?.[0] || findTask(ref); if (d && d !== t) M.addDep(plan, d.id, t.id); }
      });
      return { ok: true, added: made.map(([t]) => ({ id: t.id, title: t.title, due: t.due })) };
    }, ['tasks']),
    T('update_task', 'Change a task', 'Change a task by id (or exact title). Only the given fields change. status moves it to that column; done true/false marks it done or not done. Use empty strings to clear a date or assignee.', { id: { type: 'string' }, title: { type: 'string' }, status: { type: 'string' }, done: { type: 'boolean' }, assignee: { type: 'string' }, priority: { type: 'string' }, start: { type: 'string' }, due: { type: 'string' }, labels: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' }, milestone: { type: 'boolean' } }, async (a) => {
      const t = findTask(a.id); if (!t) return { error: 'No task with that id or title.' }; const col = a.status ? findCol(a.status) : null; if (a.status && !col) return { error: `No column called “${a.status}”. Columns: ${plan.cols.map((c) => c.name).join(', ')}` };
      edit('AI changed a task', () => { applyFields(t, a); if (col && col.id !== t.col) M.moveTo(plan, t, col.id); if (a.done != null) M.setDone(plan, t, !!a.done, M.today()); });
      return { ok: true, task: taskOut(t) };
    }, ['id']),
    T('delete_task', 'Delete a task', 'Delete a task by id or exact title. Only delete tasks the user asked to remove.', { id: { type: 'string' } }, async (a) => { const t = findTask(a.id); if (!t) return { error: 'No task with that id or title.' }; edit('AI deleted a task', () => M.deleteTasks(plan, [t.id])); return { ok: true, deleted: t.title }; }, ['id']),
    T('link_tasks', 'Link tasks', 'Make one task wait for another: "task" can start only after "waits_for" is finished. Both are ids or titles.', { task: { type: 'string' }, waits_for: { type: 'string' } }, async (a) => {
      const t = findTask(a.task), d = findTask(a.waits_for); if (!t || !d) return { error: 'Couldn’t find both tasks.' }; if (M.wouldLoop(plan, d.id, t.id)) return { error: 'That would make the tasks wait for each other.' };
      edit('AI linked tasks', () => { M.addDep(plan, d.id, t.id); if (plan.linkMove !== false) M.pushDependents(plan, d); }); return { ok: true };
    }, ['task', 'waits_for']),
    T('create_plan', 'Create a plan', 'Start a new plan and open it, empty or from a template. Templates: ' + M.TEMPLATES.map((t) => `${t.id} (${t.name})`).join(', ') + '.', { name: { type: 'string' }, template: { type: 'string' } }, async (a) => {
      const t = M.TEMPLATES.find((x) => x.id === a.template); const p = t ? newFromTemplate(t) : addPlan(M.newPlan(a.name || 'New plan')); if (a.name) p.name = String(a.name); renderAll(); return { ok: true, plan: p.name, columns: p.cols.map((c) => c.name), tasks: p.tasks.length };
    }),
    T('add_column', 'Add a column', 'Add a status column to the board. done=true means tasks in it count as finished.', { name: { type: 'string' }, done: { type: 'boolean' } }, async (a) => {
      needPlan(); if (!a.name) return { error: 'Give the column a name.' }; edit('AI added a column', () => { const di = plan.cols.findIndex((c) => c.done); const c = M.newCol(String(a.name), M.nextColor(plan.cols, M.COL_COLORS), !!a.done); plan.cols.splice(a.done || di < 0 ? plan.cols.length : di, 0, c); }); return { ok: true, columns: plan.cols.map((c) => c.name) };
    }, ['name']),
    T('plan_summary', 'Plan summary', 'Numbers and problems for the open plan: done, overdue, due this week, what to do next, and schedule problems.', {}, async () => {
      if (!plan) return { error: 'No plan is open.' }; const now = M.today(); const S = M.stats(plan, now, WS);
      return { plan: plan.name, today: now, total: S.total, done: S.done, overdue: S.overdue, due_this_week: S.week, waiting: S.blocked, finishes: S.end, next: M.upNext(plan, now, 5).map(taskOut), problems: M.problems(plan, now).map((p) => p.text) };
    }, [], false),
  ];

  /* ---------------- Keyboard ---------------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'plan' || !plan || work.style.display === 'none' || isTyping(e) || e.defaultPrevented || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop, .menu, .popover')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.toLowerCase(); const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl) {
      if (lower === 'a' && !e.shiftKey) { select(P.visible().map((t) => t.id)); return done(); }
      if (lower === 'd' && sel.size) { duplicate([...sel]); return done(); }
      if (lower === 'f') { search.focus(); search.select(); return done(); }
      return;
    }
    if (k === 'Escape') { if (panel.isOpen) panel.close(); else if (sel.size) select([]); else if (plan.view === 'timeline' && timeline.clearLink()) { /* link deselected */ } return done(); }
    if (k === 'Delete' || k === 'Backspace') { if (plan.view === 'timeline' && timeline.deleteSelectedLink()) return done(); if (sel.size) { deleteTasks([...sel]); return done(); } return; }
    if (k === 'Enter' && sel.size === 1) { openTask([...sel][0]); return done(); }
    if (k === ' ' && sel.size) { const ids = [...sel]; const all = ids.every((id) => M.isDone(plan, M.taskById(plan, id) || {})); if (ids.length === 1) setDone(ids[0], !all); else bulkDone(!all); return done(); }
    if (view().keyNav?.(e)) return done();
    if (e.altKey || e.shiftKey && k !== '?') return;
    if (lower === 'n') { newTask(); return done(); }
    if (['1', '2', '3', '4'].includes(k)) { setView({ view: VIEW_IDS[+k - 1] }); return done(); }
    if (k === '/') { search.focus(); return done(); }
    if (lower === 't' && view().today) { view().today(); return done(); }
  });
  new ResizeObserver(debounce(() => { if (!plan || !host.clientWidth) return; if (plan.view === 'list') list.resized(); else if (plan.view !== 'board') view().render(); }, 120)).observe(host);

  /* ---------------- Start ---------------- */
  function boot() {
    st = project.data('plan', blank); if (!Array.isArray(st.plans)) st.plans = [];
    plan = null; const p = st.plans.find((x) => x.id === st.active);
    if (p) openPlan(p.id); else showStart();
  }
  boot();

  return {
    el,
    onShow: () => { if (plan) renderAll(); else drawStart(); },
    onProject: () => boot(),
    undo: () => history.undo(), redo: () => history.redo(), invertSelection,
    acceptFiles: async (files) => { const f = files.find((x) => /\.(csv|tsv|ics|txt|md)$/i.test(x.name) || ['text/csv', 'text/calendar'].includes(x.type)); if (!f) return false; await importFile([f]); return true; },
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'goal') { goalDialog(p.text || '', { mk: !plan }); return; }
      if (p.kind === 'template') { const t = M.TEMPLATES.find((x) => x.id === p.template); if (t) newFromTemplate(t); return; }
      if (p.kind === 'table') { if (!plan) addPlan(M.newPlan(cap(p.name || 'Imported tasks'))); let n = 0; edit('Import tasks', () => { n = M.importRows(plan, p.rows || [], M.today()); }); toast(n ? `Added ${plural(n, 'task')}.` : 'No tasks found in that table. The first row should name the columns, like Title, Status, Due.', { kind: n ? 'ok' : 'warn' }); return; }
      if (p.kind === 'tasks' || p.kind === 'text' || p.kind === 'markdown') {
        const items = p.kind === 'tasks' ? (p.tasks || []).map((x) => (typeof x === 'string' ? { title: x } : x)) : M.linesToTasks(p.text || p.markdown || '');
        if (!items.length) { toast('No tasks found in that.', { kind: 'warn' }); return; }
        if (!plan) addPlan(M.newPlan(cap(p.title || 'Tasks')));
        let n = 0; edit('Add tasks', () => { for (const x of items) { const t = M.newTask(plan, { title: String(x.title) }); applyFields(t, { ...x, title: null }); plan.tasks.push(t); if (x.done) M.setDone(plan, t, true); n++; } });
        toast(`Added ${plural(n, 'task')} to “${plan.name}”.`, { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } }); return;
      }
      if (p.kind === 'file' && p.file) importFile([p.file]);
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [{ label: 'New plan…', icon: 'plus', onClick: showStart }, { label: 'All plans', icon: 'layout-grid', onClick: showStart }, '-',
        { label: 'Import tasks from a file…', icon: 'upload', onClick: () => importFile() }, { label: 'Download as a spreadsheet (CSV)', icon: 'download', disabled: !plan, onClick: exportCSV }, { label: 'Download calendar file (.ics)', icon: 'calendar-sync', disabled: !plan, onClick: exportICS }, '-',
        { label: 'Make a copy of this plan', icon: 'copy', disabled: !plan, onClick: copyPlan }, { label: 'Delete this plan…', icon: 'trash-2', danger: true, disabled: !plan, onClick: () => deletePlan(plan) }] },
      { label: 'Task', items: [{ label: 'New task', icon: 'plus', shortcut: 'N', disabled: !plan, onClick: () => newTask() }, { label: 'Open details', icon: 'file-text', shortcut: 'Enter', disabled: sel.size !== 1, onClick: () => openTask([...sel][0]) },
        { label: 'Mark done or not done', icon: 'circle-check', shortcut: 'Space', disabled: !sel.size, onClick: () => { const ids = [...sel]; const all = ids.every((id) => M.isDone(plan, M.taskById(plan, id) || {})); bulkDone(!all); } },
        { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', disabled: !sel.size, onClick: () => duplicate([...sel]) }, { label: 'Delete', icon: 'trash-2', shortcut: 'Del', disabled: !sel.size, onClick: () => deleteTasks([...sel]) }, '-',
        { label: 'Select all', shortcut: 'Ctrl+A', disabled: !plan, onClick: () => select(P.visible().map((t) => t.id)) }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !plan, onClick: invertSelection }, '-',
        { label: 'People and labels…', icon: 'users', disabled: !plan, onClick: peopleDialog }, { label: 'Add a column…', icon: 'columns-3', disabled: !plan, onClick: () => addCol() }] },
      { label: 'View', items: [...VIEW_IDS.map((v, i) => ({ label: cap(v), icon: { board: 'kanban', list: 'list', timeline: 'chart-gantt', calendar: 'calendar' }[v], shortcut: String(i + 1), checked: plan?.view === v, disabled: !plan, onClick: () => setView({ view: v }) })), '-',
        { label: 'Search', icon: 'search', shortcut: '/', disabled: !plan, onClick: () => search.focus() }, { label: 'Filter…', icon: 'funnel', disabled: !plan, onClick: () => openFilter(filterBtn) }, { label: 'Clear filter', disabled: !plan || !M.filterActive(plan.filter), onClick: clearFilter }, '-',
        { label: 'Go to today', icon: 'calendar-check', shortcut: 'T', disabled: !plan || !view().today, onClick: () => view().today?.() }] },
      { label: 'AI', items: aiMenu() }],
    commands: [
      { id: 'plan.new', title: 'New plan', icon: 'kanban', keywords: ['project', 'tasks', 'to do', 'todo', 'board', 'kanban', 'gantt', 'timeline', 'planner', 'schedule', 'checklist'], run: () => { shell.open?.('plan'); showStart(); } },
      { id: 'plan.goal', title: 'Break a goal into tasks', icon: 'wand-sparkles', keywords: ['plan', 'project plan', 'steps', 'breakdown', 'schedule'], run: () => { shell.open?.('plan'); goalDialog('', { mk: !plan }); } },
      { id: 'plan.task', title: 'Add a task to the plan', icon: 'plus', takesText: true, run: (a) => { if (a?.text) { const [t] = quickAddMany([a.text]); if (t) toast(`Added “${t.title}”.`, { kind: 'ok' }); } else newTask(); }, when: () => !!plan },
      { id: 'plan.next', title: 'What should I work on next?', icon: 'target', keywords: ['priorities', 'focus', 'today'], run: whatNext, when: () => !!plan },
      { id: 'plan.status', title: 'Write a status update for the plan', icon: 'file-text', keywords: ['report', 'progress', 'summary'], run: statusUpdate, when: () => !!plan },
      { id: 'plan.ics', title: 'Download the plan as a calendar file', icon: 'calendar-sync', keywords: ['ics', 'calendar', 'export', 'outlook', 'google calendar', 'apple calendar'], run: exportICS, when: () => !!plan },
    ],
    aiPlaceholder: 'Ask AI to plan, add or change tasks…',
    aiSuggestions: ['Break “launch our new website by March 1” into tasks', 'What should I work on next?', 'Move everything due this week to next Monday', 'Write a short status update for this plan'],
    aiGuide: 'You can read and change the open plan with tools. Use the task ids from the context. Dates are YYYY-MM-DD (today is in the context). Keep task titles short and start them with a verb. When asked to plan something, use add_tasks with realistic dates and depends_on links. Only delete tasks the user asked to remove.',
    getContext: () => AI.contextOf(plan, M.today(), [...sel]),
    aiTools,
  };
}
