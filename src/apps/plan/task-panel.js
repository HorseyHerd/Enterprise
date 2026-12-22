// Enterprise Plan's task details: a panel on the right with everything about one task.
import { h, clear, fmtDate } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dropdown, iconBtn, toggle, showMenu } from '../../core/ui.js';
import * as M from './model.js';
import { avatar } from './parts.js';

const REPEATS = [
  [null, 'Doesn’t repeat'], [{ every: 1, unit: 'day' }, 'Every day'], [{ every: 1, unit: 'day', weekdays: true }, 'Every weekday (Mon–Fri)'], [{ every: 1, unit: 'week' }, 'Every week'],
  [{ every: 2, unit: 'week' }, 'Every 2 weeks'], [{ every: 1, unit: 'month' }, 'Every month'], [{ every: 3, unit: 'month' }, 'Every 3 months'], [{ every: 1, unit: 'year' }, 'Every year'],
];

export function createPanel(P) {
  const el = h('aside.pp', { tabIndex: -1 }); let id = null;
  const task = () => (id ? M.taskById(P.plan(), id) : null);
  const soft = (label, fn) => P.edit(label, fn, { soft: true, keepPanel: true });

  function open(tid) { id = tid; el.classList.add('open'); render(); }
  function close() { id = null; el.classList.remove('open'); clear(el); P.panelClosed(); }

  function render() {
    const plan = P.plan(); const t = task(); if (!t || !plan) { if (id) close(); return; }
    // Keep the cursor where it was if something re-renders while typing.
    const act = document.activeElement; const key = el.contains(act) ? act.dataset.key : null; const selS = act?.selectionStart, selE = act?.selectionEnd; const y = el.querySelector('.pp-body')?.scrollTop || 0;
    const done = M.isDone(plan, t); const col = M.colById(plan, t.col); const who = M.personById(plan, t.who);
    const title = h('textarea.pp-title', { rows: 1, value: t.title, dataset: { key: 'title' }, spellcheck: true, placeholder: 'Task name' });
    title.addEventListener('input', () => { grow(title); const v = title.value.replace(/\n/g, ' '); if (v.trim()) soft('Rename task', () => { t.title = v; t.updated = Date.now(); }); });
    title.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); title.blur(); } });
    title.addEventListener('blur', () => { if (!title.value.trim()) { title.value = t.title; } });

    const field = (label, ic, ...content) => h('div.pp-field', h('span.pp-label', icon(ic, 14), label), h('div.pp-value', ...content));
    const pick = (cls, content, items) => { const b = h('button.pp-pick' + (cls ? '.' + cls : ''), { type: 'button' }, ...content); b.onclick = () => dropdown(b, typeof items === 'function' ? items() : items, { minWidth: 220 }); return b; };

    const status = pick('', [h('span.pb-dot', { style: { background: col?.color } }), col?.name || ''], () => plan.cols.map((c) => ({ label: c.name, icon: c.done ? 'circle-check' : 'circle', checked: c.id === t.col, onClick: () => P.moveCards([t.id], c.id, {}, null) })));
    const person = pick('', [avatar(who, 20), who ? who.name : h('span.dim', 'No one')], () => [
      ...plan.people.map((p) => ({ label: p.name, checked: p.id === t.who, onClick: () => P.edit('Assign', () => { t.who = p.id; t.updated = Date.now(); }) })),
      plan.people.length ? '-' : null, { label: 'No one', icon: 'user', checked: !t.who, onClick: () => P.edit('Assign', () => { t.who = null; }) }, { label: 'Add a person…', icon: 'user-plus', onClick: () => P.addPerson((p) => P.edit('Assign', () => { t.who = p.id; })) }]);
    const pr = M.PRIORITIES[t.priority];
    const priority = pick('', [h('span.pp-flag', { style: { color: pr.color } }, icon('flag', 14)), t.priority ? pr.name : h('span.dim', 'None')], () => [...M.PRIORITIES].reverse().map((p) => ({ label: p.name, icon: p.v ? 'flag' : 'circle-dashed', checked: p.v === t.priority, onClick: () => P.edit('Priority', () => { t.priority = p.v; t.updated = Date.now(); }) })));

    const dIn = (val, key, onSet) => { const i = h('input.pp-date', { type: 'date', value: val || '', dataset: { key } }); i.addEventListener('change', () => onSet(i.value || null)); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; };
    const sp = M.spanOf(t);
    const startIn = dIn(t.start, 'start', (v) => P.setDates(t.id, v, t.due || v, 'Start date'));
    const dueIn = dIn(t.due, 'due', (v) => P.setDates(t.id, t.start && v ? M.minD(t.start, v) : t.start, v, 'Due date'));
    const timeIn = h('input.pp-time', { type: 'time', value: t.time || '', dataset: { key: 'time' }, title: 'Time (optional)' }); timeIn.addEventListener('change', () => P.edit('Time', () => { t.time = timeIn.value || null; })); timeIn.addEventListener('keydown', (e) => e.stopPropagation());
    const quick = (label, d) => h('button.pp-qd', { type: 'button', onclick: () => P.setDates(t.id, t.start && d && t.start <= d ? t.start : null, d, 'Due date') }, label);
    const now = P.now();
    const dates = h('div.pp-dates', h('div.pp-daterow', h('label', 'Start', startIn), h('span.pp-arrow', '→'), h('label', 'Due', dueIn), h('label', 'Time', timeIn)),
      h('div.pp-quickdates', quick('Today', now), quick('Tomorrow', M.addDays(now, 1)), quick('Next week', M.addDays(M.startOfWeek(now, P.ws()), 7)), quick('In 2 weeks', M.addDays(now, 14)), sp || t.time ? h('button.pp-qd.clear', { type: 'button', onclick: () => P.edit('Clear dates', () => { t.start = null; t.due = null; t.time = null; t.repeat = null; }) }, 'Clear') : null),
      sp && sp[0] !== sp[1] ? h('div.pp-hint', `${M.diffDays(sp[0], sp[1]) + 1} days`) : null);
    const rep = pick('', [icon('repeat', 14), t.repeat ? M.repeatText(t.repeat) : h('span.dim', 'Doesn’t repeat')], () => REPEATS.map(([r, label]) => ({ label, checked: JSON.stringify(r) === JSON.stringify(t.repeat ? { every: t.repeat.every, unit: t.repeat.unit, ...(t.repeat.weekdays ? { weekdays: true } : {}) } : null), onClick: () => P.edit('Repeat', () => { t.repeat = r ? { ...r } : null; if (r && !t.due && !t.start) t.due = now; }) })));

    const labels = h('div.pp-labels', ...t.labels.map((lid) => M.labelById(plan, lid)).filter(Boolean).map((l) => h('span.pl-pill', { style: { '--c': l.color } }, l.name, h('button', { type: 'button', title: 'Remove label', onclick: () => P.edit('Labels', () => { t.labels = t.labels.filter((x) => x !== l.id); }) }, icon('x', 11)))));
    const addLabel = h('button.pp-add', { type: 'button' }, icon('plus', 13), 'Label');
    addLabel.onclick = () => dropdown(addLabel, [...plan.labels.map((l) => ({ label: l.name, checked: t.labels.includes(l.id), icon: 'tag', onClick: () => P.edit('Labels', () => { t.labels = t.labels.includes(l.id) ? t.labels.filter((x) => x !== l.id) : [...t.labels, l.id]; }) })), plan.labels.length ? '-' : null, { label: 'New label…', icon: 'plus', onClick: () => P.addLabel((l) => P.edit('Labels', () => { t.labels.push(l.id); })) }], { minWidth: 200 });
    labels.append(addLabel);

    const ms = toggle({ value: !!t.milestone, label: 'Milestone (a single moment, like a launch day)', onChange: (v) => P.edit('Milestone', () => { t.milestone = v; if (v && t.start) { t.due = t.due || t.start; t.start = null; } }) });

    // Links between tasks
    const deps = t.deps.map((d) => M.taskById(plan, d)).filter(Boolean); const blocks = M.dependents(plan, t);
    const linkRow = (x, removable) => h('div.pp-link' + (M.isDone(plan, x) ? '.done' : ''), h('span.pb-dot', { style: { background: M.colById(plan, x.col)?.color } }), h('button.pp-linktitle', { type: 'button', onclick: () => P.open(x.id) }, x.title), x.due ? h('span.dim', M.niceDate(x.due, now)) : null, removable ? h('button.pp-x', { type: 'button', title: 'Remove link', onclick: () => P.unlink(x.id, t.id) }, icon('x', 12)) : null);
    const addDep = h('button.pp-add', { type: 'button' }, icon('plus', 13), 'Waits for…');
    addDep.onclick = () => taskPicker(addDep, plan, t, (x) => P.link(x.id, t.id));

    // Checklist
    const ck = t.checklist; const ckDone = ck.filter((c) => c.done).length;
    const ckList = h('div.pp-ck', ...ck.map((c, i) => {
      const inp = h('input.pp-ck-text', { value: c.text, dataset: { key: 'ck' + c.id } });
      inp.addEventListener('input', () => soft('Edit checklist', () => { c.text = inp.value; }));
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); P.edit('Checklist', () => { ck.splice(i + 1, 0, { id: M.uid('ck'), text: '', done: false }); }); requestAnimationFrame(() => el.querySelector(`[data-key="ck${ck[i + 1].id}"]`)?.focus()); }
        else if (e.key === 'Backspace' && !inp.value) { e.preventDefault(); P.edit('Checklist', () => { ck.splice(i, 1); }); requestAnimationFrame(() => (i > 0 ? el.querySelector(`[data-key="ck${ck[i - 1].id}"]`) : el.querySelector('[data-key="ckadd"]'))?.focus()); }
      });
      inp.addEventListener('blur', () => { if (!inp.value.trim() && c.text === inp.value) P.edit('Checklist', () => { const k = ck.indexOf(c); if (k >= 0 && !c.text.trim()) ck.splice(k, 1); }); });
      return h('div.pp-ck-row' + (c.done ? '.done' : ''), h('button.p-check' + (c.done ? '.on' : ''), { type: 'button', style: { width: '16px', height: '16px' }, onclick: () => P.edit('Checklist', () => { c.done = !c.done; t.updated = Date.now(); }) }, c.done ? icon('check', 11) : null), inp,
        h('button.pp-x', { type: 'button', title: 'Delete item', onclick: () => P.edit('Checklist', () => { ck.splice(ck.indexOf(c), 1); }) }, icon('x', 12)));
    }));
    const ckAdd = h('input.pp-ck-add', { placeholder: ck.length ? 'Add an item' : 'Add a checklist item', dataset: { key: 'ckadd' } });
    ckAdd.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && ckAdd.value.trim()) { const lines = ckAdd.value.split(/\s*;\s*/).filter(Boolean); P.edit('Checklist', () => { for (const x of lines) ck.push({ id: M.uid('ck'), text: x.trim(), done: false }); }); requestAnimationFrame(() => el.querySelector('[data-key="ckadd"]')?.focus()); } });

    const notes = h('textarea.pp-notes', { value: t.notes, placeholder: 'Add notes, links or details…', dataset: { key: 'notes' }, rows: 3 });
    notes.addEventListener('input', () => { grow(notes); soft('Edit notes', () => { t.notes = notes.value; t.updated = Date.now(); }); });
    notes.addEventListener('keydown', (e) => e.stopPropagation());

    const comments = h('div.pp-comments', ...t.comments.map((c) => h('div.pp-comment', h('div.pp-cmeta', h('b', c.by || 'You'), h('span.dim', fmtDate(c.at))), h('div.pp-ctext', c.text), h('button.pp-x', { type: 'button', title: 'Delete comment', onclick: () => P.edit('Delete comment', () => { t.comments = t.comments.filter((x) => x !== c); }) }, icon('x', 12)))));
    const cIn = h('textarea.pp-cin', { placeholder: 'Write a comment… (Enter posts)', rows: 1, dataset: { key: 'comment' } });
    cIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && cIn.value.trim()) { e.preventDefault(); const text = cIn.value.trim(); P.edit('Comment', () => { t.comments.push({ id: M.uid('cm'), by: 'You', at: Date.now(), text }); }); requestAnimationFrame(() => el.querySelector('[data-key="comment"]')?.focus()); } });
    cIn.addEventListener('input', () => grow(cIn));

    clear(el).append(
      h('div.pp-head', h('button.pp-done' + (done ? '.on' : ''), { type: 'button', onclick: () => P.setDone(t.id, !done) }, icon(done ? 'circle-check' : 'circle', 16), done ? 'Done' : 'Mark done'),
        t.repeat && !done ? h('span.pp-rep', { title: 'When you mark it done, it comes back with the next date' }, icon('repeat', 13), M.repeatText(t.repeat)) : null, h('span.spacer'),
        iconBtn('ellipsis', 'More', (e) => P.taskMenu(e, t.id, e.currentTarget || e.target)), iconBtn('x', 'Close (Esc)', close)),
      h('div.pp-body',
        title,
        M.blockers(plan, t).length && !done ? h('div.pp-warn', icon('lock', 13), `Waiting for ${M.blockers(plan, t).map((b) => `“${b.title}”`).join(', ')}`) : null,
        h('div.pp-fields', field('Status', 'circle-dot', status), field('Assignee', 'user', person), field('Dates', 'calendar', dates), field('Repeat', 'repeat', rep), field('Priority', 'flag', priority), field('Labels', 'tag', labels), field('Type', 'diamond', ms)),
        h('div.pp-sec', h('div.pp-sech', icon('list-checks', 14), h('b', 'Checklist'), ck.length ? h('span.dim', `${ckDone}/${ck.length}`) : null, h('span.spacer'),
          h('button.pp-mini', { type: 'button', title: 'Suggest steps for this task', onclick: () => P.suggestChecklist(t.id) }, icon('sparkles', 12), 'Suggest steps'),
          ck.length ? h('button.pp-mini', { type: 'button', title: 'Make each item its own task', onclick: () => P.checklistToTasks(t.id) }, icon('list-plus', 12), 'Make tasks') : null),
        ck.length ? h('div.pp-bar', h('span', { style: { width: (ckDone / ck.length) * 100 + '%' } })) : null, ckList, ckAdd),
        h('div.pp-sec', h('div.pp-sech', icon('link', 14), h('b', 'Waits for'), h('span.spacer'), addDep), deps.length ? h('div', ...deps.map((x) => linkRow(x, true))) : h('div.pp-empty', 'Nothing. Link tasks that must finish first.'),
          blocks.length ? h('div.pp-sech.sub', h('b', 'Then these can start')) : null, ...blocks.map((x) => linkRow(x, false))),
        h('div.pp-sec', h('div.pp-sech', icon('file-text', 14), h('b', 'Notes')), notes),
        h('div.pp-sec', h('div.pp-sech', icon('message-square', 14), h('b', 'Comments'), t.comments.length ? h('span.dim', String(t.comments.length)) : null), comments, cIn),
        h('div.pp-foot', `Added ${fmtDate(t.created)} · Changed ${fmtDate(t.updated)}${t.doneCount ? ` · Done ${t.doneCount} time${t.doneCount === 1 ? '' : 's'}` : ''}`)));
    requestAnimationFrame(() => { grow(title); grow(notes); });
    el.querySelector('.pp-body').scrollTop = y;
    if (key) { const f = el.querySelector(`[data-key="${key}"]`); if (f) { f.focus({ preventScroll: true }); try { if (selS != null) f.setSelectionRange(selS, selE); } catch { /* date inputs */ } } }
  }
  const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };

  function taskPicker(anchor, plan, t, onPick) {
    const avoid = new Set([t.id, ...t.deps]);
    const items = M.sortTasks(plan.tasks.filter((x) => !avoid.has(x.id) && !M.wouldLoop(plan, x.id, t.id)), 'start', 1, plan).slice(0, 60);
    if (!items.length) { showMenu(anchor.getBoundingClientRect().left, anchor.getBoundingClientRect().bottom + 4, [{ label: 'No other tasks to link', disabled: true }]); return; }
    dropdown(anchor, items.map((x) => ({ label: x.title, hint: x.due ? M.niceDate(x.due, P.now()) : '', icon: M.isDone(plan, x) ? 'circle-check' : 'circle', onClick: () => onPick(x) })), { minWidth: 280 });
  }

  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest('input, textarea')) { e.stopPropagation(); close(); } });
  return { el, open, close, render, get id() { return id; }, get isOpen() { return !!id; } };
}
