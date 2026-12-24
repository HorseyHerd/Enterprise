// Enterprise Plan's calendar: month and week views. Drag tasks to another day, click a day to add a task there,
// and drag tasks without a date from the "No date" tray onto the calendar.
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { segmented, button, iconBtn, popover } from '../../core/ui.js';
import * as M from './model.js';
import { card, parseChips, avatar } from './parts.js';

const LANE = 22, HEAD = 26;

export function createCalendar(P) {
  const el = h('div.pc'); const top = h('div.pc-top'); const wrap = h('div.pc-wrap'); const grid = h('div.pc-grid', { tabIndex: -1 }); const tray = h('div.pc-tray', { dataset: { drawer: 'right', drawerLabel: 'No date', drawerIcon: 'calendar-x' } });
  wrap.append(grid, tray); el.append(top, wrap);
  let cursor = null;

  const mode = () => P.plan()?.calMode || 'month';
  function colorOf(plan, t) { const l = t.labels.map((id) => M.labelById(plan, id)).find(Boolean); if (l) return l.color; const ci = plan.cols.findIndex((c) => c.id === t.col); return ci <= 0 ? plan.color || '#4f86ff' : plan.cols[ci].color; }

  function render() {
    const plan = P.plan(); if (!plan) return; cursor ||= P.now();
    const ws = P.ws(); const m = mode(); const cd = M.parseD(cursor);
    const first = m === 'month' ? M.startOfWeek(M.startOfMonth(cursor), ws) : M.startOfWeek(cursor, ws);
    const weeks = m === 'month' ? 6 : 1; const last = M.addDays(first, weeks * 7 - 1);
    const title = m === 'month' ? `${M.monthName(cd.getMonth())} ${cd.getFullYear()}` : weekTitle(first, last);
    const undated = P.visible().filter((t) => !M.spanOf(t) && !M.isDone(plan, t));
    clear(top).append(
      iconBtn('chevron-left', m === 'month' ? 'Previous month' : 'Previous week', () => go(-1)), iconBtn('chevron-right', m === 'month' ? 'Next month' : 'Next week', () => go(1)),
      button({ label: 'Today', size: 'sm', onClick: () => { cursor = P.now(); render(); } }), h('h3.pc-title', title), h('span.spacer'),
      button({ icon: 'calendar-x', label: `No date (${undated.length})`, size: 'sm', active: plan.calTray !== false, title: 'Tasks without a date. Drag one onto a day to schedule it.', onClick: () => P.setView({ calTray: plan.calTray === false }) }),
      segmented({ options: [{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }], value: m, onChange: (v) => P.setView({ calMode: v }) }));

    const tasks = P.visible().filter((t) => M.spanOf(t));
    const heads = h('div.pc-dows', Array.from({ length: 7 }, (_, i) => { const d = M.addDays(first, i); return h('div', M.dayName(M.dow(d), true)); }));
    const body = h('div.pc-weeks' + (m === 'week' ? '.week' : ''));
    clear(grid).append(heads, body);
    const rowH = m === 'month' ? Math.max(92, Math.floor((grid.clientHeight - 30) / 6)) : Math.max(300, grid.clientHeight - 30);
    const maxLanes = m === 'month' ? Math.max(1, Math.floor((rowH - HEAD - 20) / LANE)) : 99;
    for (let w = 0; w < weeks; w++) body.append(weekRow(plan, tasks, M.addDays(first, w * 7), cd.getMonth(), maxLanes, rowH, m));

    tray.style.display = plan.calTray === false ? 'none' : '';
    clear(tray).append(h('div.pc-tray-head', icon('calendar-x', 14), h('b', 'No date'), h('span.pb-count', String(undated.length))),
      h('div.pc-tray-tip', 'Drag a task onto a day to schedule it.'),
      h('div.pc-tray-list', undated.length ? M.sortTasks(undated, 'col', 1, plan).map((t) => card(P, t)) : h('div.pc-tray-empty', 'Everything has a date.')));
  }
  const weekTitle = (a, b) => { const A = M.parseD(a), B = M.parseD(b); return A.getMonth() === B.getMonth() ? `${M.monthName(A.getMonth())} ${A.getDate()} – ${B.getDate()}, ${B.getFullYear()}` : `${M.monthName(A.getMonth(), true)} ${A.getDate()} – ${M.monthName(B.getMonth(), true)} ${B.getDate()}, ${B.getFullYear()}`; };
  function go(n) { cursor = mode() === 'month' ? M.addMonths(M.startOfMonth(cursor), n) : M.addDays(cursor, 7 * n); render(); }

  function weekRow(plan, tasks, ws, month, maxLanes, rowH, m) {
    const we = M.addDays(ws, 6); const now = P.now();
    const evs = tasks.map((t) => { const [a, b] = M.spanOf(t); if (b < ws || a > we) return null; const s = M.maxD(a, ws), e = M.minD(b, we); return { t, c: M.diffDays(ws, s), n: M.diffDays(s, e) + 1, L: a < ws, R: b > we }; }).filter(Boolean)
      .sort((x, y) => x.c - y.c || y.n - x.n || (x.t.time || '99').localeCompare(y.t.time || '99') || y.t.priority - x.t.priority || x.t.order - y.t.order);
    const lanes = []; for (const e of evs) { let k = 0; while (lanes[k]?.some((o) => e.c < o.c + o.n && o.c < e.c + e.n)) k++; (lanes[k] ||= []).push(e); e.lane = k; }
    const needed = lanes.length; const show = Math.min(needed, maxLanes);
    const row = h('div.pc-week', { style: { gridTemplateRows: `${HEAD}px repeat(${Math.max(show, 0)}, ${m === 'week' ? 30 : LANE}px) 1fr`, minHeight: rowH + 'px' } });
    for (let i = 0; i < 7; i++) {
      const d = M.addDays(ws, i); const dt = M.parseD(d);
      row.append(h('div.pc-day' + (dt.getMonth() !== month && m === 'month' ? '.out' : '') + (d === now ? '.today' : '') + ([0, 6].includes(dt.getDay()) ? '.we' : ''), { dataset: { date: d }, style: { gridColumn: i + 1 + ' / span 1', gridRow: '1 / -1' } },
        h('span.pc-num', dt.getDate() === 1 && m === 'month' ? `${M.monthName(dt.getMonth(), true)} 1` : String(dt.getDate())), h('button.pc-dayadd', { type: 'button', title: 'Add a task on ' + M.longDate(d), tabIndex: -1 }, icon('plus', 13))));
    }
    for (const e of evs) {
      if (e.lane >= show) continue; const t = e.t; const done = M.isDone(plan, t); const single = M.spanOf(t)[0] === M.spanOf(t)[1];
      row.append(h('div.pc-ev' + (single ? '.single' : '.multi') + (done ? '.done' : '') + (e.L ? '.l' : '') + (e.R ? '.r' : '') + (P.isSelected(t.id) ? '.sel' : '') + (m === 'week' ? '.big' : ''), {
        dataset: { id: t.id }, title: `${t.title}${t.time ? ' · ' + M.niceTime(t.time) : ''}${t.who ? ' · ' + (M.personById(plan, t.who)?.name || '') : ''}`, style: { gridColumn: `${e.c + 1} / span ${e.n}`, gridRow: String(e.lane + 2), '--c': colorOf(plan, t) },
      }, single ? h('span.pc-dot' + (done ? '.on' : '')) : null, t.time ? h('span.pc-time', M.niceTime(t.time)) : null, t.milestone ? icon('diamond', 11) : null, h('span.pc-ev-text', t.title), m === 'week' && t.who ? avatar(M.personById(plan, t.who), 18) : null));
    }
    if (needed > show) {
      for (let i = 0; i < 7; i++) {
        const hidden = evs.filter((e) => e.lane >= show && e.c <= i && i < e.c + e.n).length;
        if (hidden) row.append(h('button.pc-more', { type: 'button', dataset: { date: M.addDays(ws, i) }, style: { gridColumn: `${i + 1} / span 1`, gridRow: String(show + 2) } }, `+${hidden} more`));
      }
    }
    return row;
  }

  /* ---------------- Events ---------------- */
  grid.addEventListener('click', (e) => {
    const more = e.target.closest('.pc-more'); if (more) { dayPopover(more, more.dataset.date); return; }
    if (e.target.closest('.pc-ev')) return;
    const day = e.target.closest('.pc-day'); if (day && e.target.closest('.pc-dayadd')) { quickAdd(day, day.dataset.date); return; }
    if (day) P.select([]);
  });
  grid.addEventListener('dblclick', (e) => { const ev = e.target.closest('.pc-ev'); if (ev) { P.open(ev.dataset.id); return; } const day = e.target.closest('.pc-day'); if (day && !e.target.closest('.pc-dayadd')) quickAdd(day, day.dataset.date); });
  grid.addEventListener('contextmenu', (e) => { const ev = e.target.closest('.pc-ev'); if (ev) { P.taskMenu(e, ev.dataset.id); return; } const day = e.target.closest('.pc-day'); if (day) P.dayMenu(e, day.dataset.date, () => quickAdd(day, day.dataset.date)); });
  tray.addEventListener('dblclick', (e) => { const c = e.target.closest('.pb-card'); if (c) P.open(c.dataset.id); });
  tray.addEventListener('contextmenu', (e) => { const c = e.target.closest('.pb-card'); if (c) P.taskMenu(e, c.dataset.id); });

  // Drag tasks (from the calendar or the tray) onto a day.
  for (const host of [grid, tray]) host.addEventListener('pointerdown', (e) => {
    const src = e.target.closest('.pc-ev, .pb-card'); if (!src || e.button !== 0 || e.target.closest('button')) return;
    const id = src.dataset.id; const sx = e.clientX, sy = e.clientY; let ghost = null, over = null;
    const fromDay = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.pc-week')?.querySelectorAll('.pc-day'); let grabDate = null;
    if (fromDay && src.classList.contains('pc-ev')) { for (const d of fromDay) { const b = d.getBoundingClientRect(); if (e.clientX >= b.left && e.clientX < b.right) grabDate = d.dataset.date; } }
    const move = (ev) => {
      if (!ghost) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; ghost = src.cloneNode(true); ghost.classList.add('pc-ghost'); const r = src.getBoundingClientRect(); ghost.style.width = Math.min(r.width, 240) + 'px'; document.body.append(ghost); src.classList.add('dragging'); }
      ghost.style.left = ev.clientX + 8 + 'px'; ghost.style.top = ev.clientY + 6 + 'px';
      const day = dayAt(ev.clientX, ev.clientY); if (over !== day) { over?.classList.remove('drop'); over = day; over?.classList.add('drop'); }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); over?.classList.remove('drop');
      if (!ghost) { P.click(id, ev); return; }
      ghost.remove(); src.classList.remove('dragging'); if (!over) return;
      const t = M.taskById(P.plan(), id); const sp = M.spanOf(t); const to = over.dataset.date;
      if (!sp) P.setDates(id, null, to, 'Schedule task');
      else { const delta = M.diffDays(grabDate || sp[0], to); if (delta) P.shiftTasks([id], delta); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  function dayAt(x, y) {
    for (const d of grid.querySelectorAll('.pc-day')) { const b = d.getBoundingClientRect(); if (x >= b.left && x < b.right && y >= b.top && y < b.bottom) return d; }
    return null;
  }

  function quickAdd(anchor, date) {
    const inp = h('input', { placeholder: 'Task name, e.g. “Dentist 3pm”' }); const chips = h('div.pb-chips'); let skip = [];
    const preview = () => { const q = P.parse(inp.value, skip); clear(chips).append(inp.value.trim() && q.found.length ? parseChips(q, (k) => { skip.push(k); preview(); inp.focus(); }) : ''); };
    const pop = popover(anchor, h('div.pc-quick', h('div.pc-quick-date', icon('calendar', 13), M.longDate(date)), inp, chips, h('div.pb-tip', 'Enter adds the task. Esc closes.')), { width: 300, placement: 'bottom' });
    inp.addEventListener('input', preview);
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && inp.value.trim()) { P.quickAddMany([inp.value.trim()], { skip, defaults: { due: date } }); inp.value = ''; preview(); }
      else if (e.key === 'Escape') pop.close();
    });
    setTimeout(() => inp.focus(), 0);
  }
  function dayPopover(anchor, date) {
    const plan = P.plan(); const list = P.visible().filter((t) => { const sp = M.spanOf(t); return sp && sp[0] <= date && date <= sp[1]; });
    const pop = popover(anchor, h('div.pc-daypop', h('div.pc-quick-date', icon('calendar', 13), M.longDate(date)), ...M.sortTasks(list, 'priority', 1, plan).map((t) => card(P, t))), { width: 300 });
    pop.el.addEventListener('click', (e) => { const c = e.target.closest('.pb-card'); if (c && !e.target.closest('button')) { pop.close(); P.click(c.dataset.id, e); } });
  }
  function keyNav(e) {
    if (e.key === 'PageUp' || (e.altKey && e.key === 'ArrowLeft')) { go(-1); return true; }
    if (e.key === 'PageDown' || (e.altKey && e.key === 'ArrowRight')) { go(1); return true; }
    return false;
  }
  function showDate(d) { cursor = d; render(); }
  return { el, render, keyNav, markSelection: () => { for (const x of el.querySelectorAll('.pc-ev, .pb-card')) x.classList.toggle('sel', P.isSelected(x.dataset.id)); }, showDate, today: () => showDate(P.now()) };
}
