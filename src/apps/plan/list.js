// Enterprise Plan's list: a table of tasks grouped by status (or person, priority, label), with inline editing.
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as M from './model.js';
import { avatar, dueChip, labelPills, priorityFlag, checkBtn, parseChips } from './parts.js';

const COLS = [
  { key: 'title', label: 'Task', w: 'minmax(260px, 1fr)' }, { key: 'col', label: 'Status', w: '140px' }, { key: 'who', label: 'Assignee', w: '150px' },
  { key: 'start', label: 'Start', w: '108px' }, { key: 'due', label: 'Due', w: '118px' }, { key: 'priority', label: 'Priority', w: '104px' }, { key: 'labels', label: 'Labels', w: '170px' },
];

export function createList(P) {
  const el = h('div.pli', { tabIndex: -1 }); const collapsed = new Set(); let adding = null; let renaming = null; // { id, value, sel, input }
  let cols = COLS, grid = '';
  const layout = () => {
    cols = el.clientWidth && el.clientWidth < 1060 ? COLS.filter((c) => c.key !== 'start') : COLS;
    grid = `34px ${cols.map((c) => c.w).join(' ')} 34px`;
    el.style.setProperty('--pli-min', 34 * 2 + 16 + 260 + cols.filter((c) => c.key !== 'title').reduce((s, c) => s + parseInt(c.w, 10), 0) + 'px');
  };

  function render() {
    const plan = P.plan(); if (!plan) return; const y = el.scrollTop; layout();
    if (renaming?.input?.isConnected) { renaming.value = renaming.input.value; renaming.sel = [renaming.input.selectionStart, renaming.input.selectionEnd]; }
    if (renaming && !M.taskById(plan, renaming.id)) renaming = null;
    const by = P.groupBy();
    const sort = plan.sort || { key: 'order', dir: 1 };
    const head = h('div.pli-row.pli-head', { style: { gridTemplateColumns: grid } }, h('span'), ...cols.map((c) => {
      const on = sort.key === c.key && c.key !== 'labels';
      return h('button.pli-th' + (on ? '.on' : ''), { type: 'button', disabled: c.key === 'labels', title: c.key === 'labels' ? '' : 'Sort by ' + c.label.toLowerCase(), onclick: () => P.setSort(c.key) }, c.label, on ? icon(sort.dir > 0 ? 'chevron-up' : 'chevron-down', 13) : null);
    }), h('span'));
    const body = h('div.pli-body');
    for (const g of M.groupsOf(plan, P.visible(), by)) {
      if (by !== 'none' && !g.tasks.length && g.key === 'none') continue;
      const open = !collapsed.has(g.key);
      if (by !== 'none') body.append(h('div.pli-group', { dataset: { group: g.key }, onclick: () => { open ? collapsed.add(g.key) : collapsed.delete(g.key); render(); } }, icon(open ? 'chevron-down' : 'chevron-right', 15), h('span.pb-dot', { style: { background: g.color } }), h('b', g.name), h('span.pb-count', String(g.tasks.length)), g.col?.done ? h('span.pli-gnote', 'counts as done') : null));
      if (!open) continue;
      const list = sort.key === 'order' ? M.sortTasks(g.tasks, 'col', 1, plan) : M.sortTasks(g.tasks, sort.key, sort.dir, plan);
      for (const t of list) body.append(row(t, g));
      if (adding?.group === g.key) body.append(addRow(g, by));
      else body.append(h('button.pli-add', { type: 'button', dataset: { group: g.key }, onclick: () => { adding = { group: g.key, text: '', focus: true }; render(); } }, icon('plus', 14), 'Add task'));
    }
    if (!plan.tasks.length) body.append(h('div.pli-empty', 'No tasks yet. Click “Add task” or press N.'));
    else if (!P.visible().length) body.append(h('div.pli-empty', 'No tasks match the filter.'));
    clear(el).append(head, body); el.scrollTop = y;
    const inp = el.querySelector('.pli-addrow input'); if (inp && adding?.focus) { inp.focus(); adding.focus = false; }
    if (renaming?.input?.isConnected) { renaming.input.focus({ preventScroll: true }); try { renaming.input.setSelectionRange(...renaming.sel); } catch { /* ignore */ } }
  }

  function row(t, g) {
    const plan = P.plan(); const done = M.isDone(plan, t); const c = M.colById(plan, t.col); const who = M.personById(plan, t.who); const block = M.blockers(plan, t);
    const pr = M.PRIORITIES[t.priority];
    return h('div.pli-row' + (done ? '.done' : '') + (P.isSelected(t.id) ? '.sel' : ''), { style: { gridTemplateColumns: grid }, dataset: { id: t.id, group: g.key } },
      h('span.pli-c', h('span.pli-grip', { title: 'Drag to move' }, icon('grip-vertical', 14)), checkBtn(P, t, 17)),
      h('span.pli-c.pli-title', renaming?.id === t.id ? renameInput(t) : h('span.pli-text', { title: 'Double-click to rename' }, t.title), t.milestone ? h('span.pmeta', { title: 'Milestone' }, icon('diamond', 12)) : null, t.checklist.length ? h('span.pmeta', icon('list-checks', 12), `${t.checklist.filter((x) => x.done).length}/${t.checklist.length}`) : null, block.length && !done ? h('span.pmeta.wait', { title: 'Waiting for: ' + block.map((b) => b.title).join(', ') }, icon('lock', 12)) : null, t.notes.trim() ? h('span.pmeta', { title: 'Has notes' }, icon('file-text', 12)) : null, t.repeat ? h('span.pmeta', { title: M.repeatText(t.repeat) }, icon('repeat', 12)) : null),
      h('span.pli-c', h('button.pli-pill', { type: 'button', dataset: { edit: 'col' }, style: { '--c': c?.color || '#8a94a6' } }, c?.name || '')),
      h('span.pli-c', h('button.pli-who', { type: 'button', dataset: { edit: 'who' } }, avatar(who, 20), h('span', who ? who.name : 'No one'))),
      cols.some((c) => c.key === 'start') ? h('span.pli-c', h('button.pli-date', { type: 'button', dataset: { edit: 'start' } }, t.start ? M.niceDate(t.start, P.now()) : h('span.dim', '—'))) : null,
      h('span.pli-c', h('button.pli-date', { type: 'button', dataset: { edit: 'due' } }, t.due ? dueChip(P, { ...t, start: null }) : h('span.dim', '—'))),
      h('span.pli-c', h('button.pli-pri', { type: 'button', dataset: { edit: 'priority' } }, t.priority ? priorityFlag(t) : null, h('span', { style: t.priority ? { color: pr.color } : {} }, t.priority ? pr.short : h('span.dim', '—')))),
      h('span.pli-c', h('button.pli-labels', { type: 'button', dataset: { edit: 'labels' } }, labelPills(P, t, { max: 3 }) || h('span.dim', '—'))),
      h('span.pli-c', h('button.pli-more', { type: 'button', title: 'More', dataset: { edit: 'menu' } }, icon('ellipsis', 15))));
  }

  function addRow(g, by) {
    const inp = h('input', { placeholder: 'Task name. Try “Send invoice fri !high @alex”', value: adding.text || '' }); const chips = h('div.pb-chips'); let skip = [];
    const preview = () => { const q = P.parse(inp.value, skip); clear(chips).append(inp.value.trim() && q.found.length ? parseChips(q, (k) => { skip.push(k); preview(); inp.focus(); }) : ''); adding.text = inp.value; };
    inp.addEventListener('input', preview);
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); P.quickAddMany([inp.value.trim()], { col: by === 'col' ? g.key : null, set: by !== 'col' ? g.set : null, skip }); adding = { group: g.key, text: '', focus: true }; render(); }
      else if (e.key === 'Escape') { adding = null; render(); el.focus(); }
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (adding && !inp.value.trim() && !el.contains(document.activeElement)) { adding = null; render(); } }, 150));
    queueMicrotask(preview);
    return h('div.pli-addrow', { dataset: { group: g.key } }, icon('plus', 14), h('div.pli-addwrap', inp, chips));
  }

  /* ---------------- Events ---------------- */
  el.addEventListener('click', (e) => {
    const r = e.target.closest('.pli-row[data-id]'); if (!r) { if (!e.target.closest('.pli-group, .pli-add, .pli-addrow, .pli-head')) P.select([]); return; }
    const id = r.dataset.id; const ed = e.target.closest('[data-edit]');
    if (ed) { e.stopPropagation(); P.select([id]); P.fieldMenu(ed, id, ed.dataset.edit); return; }
    if (e.target.closest('.p-check')) return;
    P.click(id, e);
  });
  el.addEventListener('dblclick', (e) => { const tx = e.target.closest('.pli-text'); const r = e.target.closest('.pli-row[data-id]'); if (tx && r) renameInline(r.dataset.id); });
  el.addEventListener('contextmenu', (e) => { const r = e.target.closest('.pli-row[data-id]'); if (r) P.taskMenu(e, r.dataset.id); });
  function renameInline(id) { const t = M.taskById(P.plan(), id); if (!t) return; renaming = { id, value: t.title, sel: [0, t.title.length] }; render(); }
  function renameInput(t) {
    const inp = h('input.pli-rename', { value: renaming.value }); renaming.input = inp;
    const finish = (save) => { if (!renaming || renaming.input !== inp) return; const v = inp.value.trim(); renaming = null; if (save && v && v !== t.title) P.edit('Rename task', () => { t.title = v; t.updated = Date.now(); }); else render(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    // A re-render replaces the input; only a real blur (focus moved elsewhere) saves.
    inp.addEventListener('blur', () => setTimeout(() => { if (inp.isConnected && document.activeElement !== inp) finish(true); }, 0));
    inp.addEventListener('click', (e) => e.stopPropagation()); inp.addEventListener('dblclick', (e) => e.stopPropagation());
    return inp;
  }

  // Drag rows by the grip to reorder or move between groups.
  el.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.pli-grip'); if (!grip || e.button !== 0) return; e.preventDefault();
    const rowEl = grip.closest('.pli-row'); const id = rowEl.dataset.id; const ids = P.isSelected(id) && P.selected().size > 1 ? [...P.selected()] : [id];
    const r = rowEl.getBoundingClientRect(); const ghost = rowEl.cloneNode(true); ghost.classList.add('pli-ghost'); Object.assign(ghost.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' }); document.body.append(ghost);
    const oy = e.clientY - r.top; const line = h('div.pli-drop'); let target = null;
    ids.forEach((x) => el.querySelector(`.pli-row[data-id="${x}"]`)?.classList.add('dragging'));
    const move = (ev) => {
      ghost.style.top = ev.clientY - oy + 'px'; const body = el.querySelector('.pli-body');
      const items = [...body.children].filter((x) => x.dataset.group && !x.classList.contains('dragging'));
      let k = items.findIndex((x) => { const b = x.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; }); if (k < 0) k = items.length;
      const at = items[k], prev = items[k - 1];
      if (at?.dataset.id) target = { groupKey: at.dataset.group, beforeId: at.dataset.id };
      else if (prev) target = { groupKey: prev.dataset.group, afterId: prev.dataset.id || null };
      else target = { groupKey: at?.dataset.group || null, beforeId: items.find((x) => x.dataset.id)?.dataset.id || null };
      if (at) body.insertBefore(line, at); else body.append(line);
      const b = el.getBoundingClientRect(); el.scrollTop += ev.clientY < b.top + 50 ? -10 : ev.clientY > b.bottom - 50 ? 10 : 0;
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); ghost.remove(); line.remove();
      el.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging'));
      if (target) P.moveRows(ids, target);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });

  function keyNav(e) {
    const rows = [...el.querySelectorAll('.pli-row[data-id]')]; if (!rows.length || !/^Arrow(Up|Down)$/.test(e.key)) return false;
    const sel = [...P.selected()]; const i = sel.length ? rows.findIndex((r) => r.dataset.id === sel[sel.length - 1]) : -1;
    const next = rows[Math.max(0, Math.min(rows.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (e.altKey && i >= 0) { const prev = rows[i + (e.key === 'ArrowDown' ? 2 : -1)]; const tgt = e.key === 'ArrowDown' ? (prev ? { beforeId: prev.dataset.id, groupKey: prev.dataset.group } : { afterId: rows[i + 1]?.dataset.id, groupKey: rows[i + 1]?.dataset.group }) : { beforeId: prev?.dataset.id, groupKey: prev?.dataset.group }; if (tgt.beforeId || tgt.afterId) P.moveRows([rows[i].dataset.id], tgt); return true; }
    P.select([next.dataset.id]); next.scrollIntoView({ block: 'nearest' }); return true;
  }
  function markSelection() { for (const r of el.querySelectorAll('.pli-row[data-id]')) r.classList.toggle('sel', P.isSelected(r.dataset.id)); }
  function scrollTo(id) { el.querySelector(`.pli-row[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }); }
  // On resize, only re-render when the set of columns changes (a re-render would end an inline rename).
  const resized = () => { const before = cols.length; const want = el.clientWidth && el.clientWidth < 1060 ? COLS.length - 1 : COLS.length; if (want !== before) render(); };
  return { el, render, keyNav, markSelection, scrollTo, resized, openAdd: (groupKey) => { adding = { group: groupKey, text: '', focus: true }; render(); } };
}
