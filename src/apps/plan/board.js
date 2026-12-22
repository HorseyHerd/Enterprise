// Enterprise Plan's board: columns of cards you drag between, with optional swimlanes (by person, priority or label).
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as M from './model.js';
import { card, parseChips } from './parts.js';

export function createBoard(P) {
  const el = h('div.pb', { tabIndex: -1 });
  let groups = [], addOpen = null, showOldDone = false;

  function render() {
    const plan = P.plan(); if (!plan) return;
    const scroll = { x: el.scrollLeft, y: el.scrollTop };
    const vis = P.visible(); const gb = P.groupBy(); const by = gb === 'none' || gb === 'col' ? 'none' : gb;
    groups = M.groupsOf(plan, vis, by); if (by !== 'none') groups = groups.filter((g) => g.tasks.length || g.key !== 'none' || !vis.length);
    const hideOld = P.hideOldDone(); const cutoff = Date.now() - 7 * 86400000;
    const grid = h('div.pb-grid', { style: { gridTemplateColumns: `repeat(${plan.cols.length}, minmax(260px, 300px)) 230px` } });
    for (const c of plan.cols) {
      const n = vis.filter((t) => t.col === c.id).length; const over = c.wip && plan.tasks.filter((t) => t.col === c.id).length > c.wip;
      const name = h('span.pb-col-name', { title: 'Double-click to rename', ondblclick: () => P.renameCol(c.id, name) }, c.name);
      grid.append(h('div.pb-head' + (over ? '.over' : ''), { dataset: { col: c.id }, oncontextmenu: (e) => P.colMenu(e, c.id) },
        h('span.pb-dot', { style: { background: c.color } }), name, c.done ? h('span.pb-done-tag', { title: 'Tasks here count as done' }, icon('check', 11)) : null,
        h('span.pb-count', { title: c.wip ? `Limit: ${c.wip}` : '' }, c.wip ? `${n}/${c.wip}` : String(n)), h('span.spacer'),
        h('button.pb-hbtn', { type: 'button', title: 'Add a task to this column', onclick: () => openAdd(c.id, groups[0]?.key) }, icon('plus', 15)),
        h('button.pb-hbtn', { type: 'button', title: 'Column options', onclick: (e) => P.colMenu(e, c.id) }, icon('ellipsis', 15))));
    }
    grid.append(h('div.pb-head.add', h('button.pb-addcol', { type: 'button', onclick: () => P.addCol() }, icon('plus', 15), 'Add column')));
    for (const g of groups) {
      if (by !== 'none') grid.append(h('div.pb-lane', { style: { gridColumn: '1 / -1' } }, h('span.pb-dot', { style: { background: g.color } }), h('b', g.name), h('span.pb-count', String(g.tasks.length))));
      for (const c of plan.cols) {
        let list = M.sortTasks(g.tasks.filter((t) => t.col === c.id), 'order');
        let hidden = 0; if (c.done && hideOld && !showOldDone) { const keep = list.filter((t) => !t.doneAt || t.doneAt > cutoff); hidden = list.length - keep.length; list = keep; }
        const cell = h('div.pb-cell', { dataset: { col: c.id, lane: g.key } }, ...list.map((t) => card(P, t, { lane: g.key })));
        if (hidden) cell.append(h('button.pb-more', { type: 'button', onclick: () => { showOldDone = true; render(); } }, `Show ${hidden} older finished task${hidden === 1 ? '' : 's'}`));
        if (addOpen && addOpen.col === c.id && addOpen.lane === g.key) cell.append(addBox(c.id, g));
        else cell.append(h('button.pb-add', { type: 'button', onclick: () => openAdd(c.id, g.key) }, icon('plus', 14), 'Add task'));
        grid.append(cell);
      }
      grid.append(h('div.pb-fill'));
    }
    clear(el).append(grid); el.scrollLeft = scroll.x; el.scrollTop = scroll.y;
    const inp = el.querySelector('.pb-addbox textarea'); if (inp && addOpen?.focus) { inp.focus(); addOpen.focus = false; }
  }

  /* ---------------- Adding ---------------- */
  function openAdd(col, lane) { addOpen = { col, lane: lane ?? groups[0]?.key ?? 'all', focus: true, text: '' }; render(); }
  function addBox(col, g) {
    const ta = h('textarea', { rows: 2, placeholder: 'Task name. Try “Call Sam fri !high #venue”', value: addOpen.text || '' }); const chips = h('div.pb-chips');
    let skip = [];
    const preview = () => { const q = P.parse(ta.value, skip); clear(chips).append(ta.value.trim() && q.found.length ? parseChips(q, (k) => { skip.push(k); preview(); ta.focus(); }) : ''); addOpen.text = ta.value; };
    const submit = () => {
      const lines = ta.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); if (!lines.length) return;
      P.quickAddMany(lines, { col, set: g.set, skip }); addOpen.text = ''; addOpen.focus = true; skip = []; render();
    };
    ta.addEventListener('input', preview);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); addOpen = null; render(); el.focus(); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (addOpen && !ta.value.trim() && !el.contains(document.activeElement)) { addOpen = null; render(); } }, 150));
    queueMicrotask(preview);
    return h('div.pb-addbox', ta, chips, h('div.pb-addbtns', h('button.btn.btn-primary.btn-sm', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: submit }, 'Add'), h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: () => { addOpen = null; render(); } }, 'Cancel'), h('span.pb-tip', 'Enter adds · one line per task')));
  }

  /* ---------------- Clicking and dragging cards ---------------- */
  el.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.pb-card'); if (!c || e.button !== 0 || e.target.closest('button, a, input, textarea')) return;
    const id = c.dataset.id; const sx = e.clientX, sy = e.clientY; let dragging = null;
    const move = (ev) => {
      if (!dragging) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; dragging = startDrag(c, id, ev); }
      dragging.move(ev);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc, true);
      if (dragging) dragging.drop(ev); else P.click(id, ev);
    };
    const esc = (ev) => { if (ev.key === 'Escape' && dragging) { ev.stopPropagation(); dragging.cancel(); dragging = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc, true); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', esc, true);
  });
  el.addEventListener('dblclick', (e) => { const c = e.target.closest('.pb-card'); if (c && !e.target.closest('button')) P.open(c.dataset.id); });
  el.addEventListener('contextmenu', (e) => { const c = e.target.closest('.pb-card'); if (c) P.taskMenu(e, c.dataset.id); });
  el.addEventListener('pointerdown', (e) => { if (e.target === el || e.target.classList.contains('pb-grid') || e.target.classList.contains('pb-cell')) P.select([]); });

  function startDrag(cardEl, id, ev) {
    const plan = P.plan(); const ids = P.isSelected(id) && P.selected().size > 1 ? M.sortTasks(plan.tasks.filter((t) => P.isSelected(t.id)), 'order').map((t) => t.id) : [id];
    const r = cardEl.getBoundingClientRect(); const ox = ev.clientX - r.left, oy = ev.clientY - r.top;
    const ghost = cardEl.cloneNode(true); ghost.classList.add('pb-ghost'); Object.assign(ghost.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
    if (ids.length > 1) ghost.append(h('span.pb-ghost-n', String(ids.length)));
    document.body.append(ghost);
    const srcs = ids.map((x) => el.querySelector(`.pb-card[data-id="${x}"]`)).filter(Boolean); srcs.forEach((s) => s.classList.add('dragging'));
    const ph = h('div.pb-ph', { style: { height: r.height + 'px' } }); let target = null; let raf = 0, vx = 0, vy = 0;
    const scrollLoop = () => { if (vx || vy) { el.scrollLeft += vx; el.scrollTop += vy; } raf = requestAnimationFrame(scrollLoop); }; raf = requestAnimationFrame(scrollLoop);
    const place = (x, y) => {
      const under = document.elementFromPoint(x, y); const cell = under?.closest?.('.pb-cell'); if (!cell || !el.contains(cell)) { ph.remove(); target = null; return; }
      const cards = [...cell.querySelectorAll('.pb-card:not(.dragging)')]; let idx = cards.length;
      for (const [i, k] of cards.entries()) { const b = k.getBoundingClientRect(); if (y < b.top + b.height / 2) { idx = i; break; } }
      const before = cards[idx] || cell.querySelector('.pb-more, .pb-add, .pb-addbox'); if (before) cell.insertBefore(ph, before); else cell.append(ph);
      target = { col: cell.dataset.col, lane: cell.dataset.lane, at: { beforeId: cards[idx]?.dataset.id || null, afterId: cards[idx] ? null : cards[cards.length - 1]?.dataset.id || null } };
    };
    const cleanup = () => { cancelAnimationFrame(raf); ghost.remove(); ph.remove(); srcs.forEach((s) => s.classList.remove('dragging')); document.body.classList.remove('pb-dragging'); };
    document.body.classList.add('pb-dragging');
    return {
      move(e) {
        ghost.style.left = e.clientX - ox + 'px'; ghost.style.top = e.clientY - oy + 'px'; place(e.clientX, e.clientY);
        const b = el.getBoundingClientRect(); const edge = 60;
        vx = e.clientX < b.left + edge ? -12 : e.clientX > b.right - edge ? 12 : 0; vy = e.clientY < b.top + edge ? -10 : e.clientY > b.bottom - edge ? 10 : 0;
      },
      drop() {
        cleanup(); if (!target) return; const g = groups.find((x) => x.key === target.lane);
        P.moveCards(ids, target.col, target.at, g && target.lane !== 'all' ? g : null);
      },
      cancel() { cleanup(); },
    };
  }

  /* ---------------- Keyboard: arrows move the selection, Alt+arrows move the card ---------------- */
  function keyNav(e) {
    const sel = [...P.selected()]; const cur = sel.length === 1 ? sel[0] : null;
    const cards = [...el.querySelectorAll('.pb-card')]; if (!cards.length) return false;
    if (!cur) { if (/^Arrow/.test(e.key)) { P.select([cards[0].dataset.id]); scrollTo(cards[0].dataset.id); return true; } return false; }
    const node = el.querySelector(`.pb-card[data-id="${cur}"]`); if (!node) return false; const cell = node.parentElement; const inCell = [...cell.querySelectorAll('.pb-card')]; const i = inCell.indexOf(node);
    const cells = [...el.querySelectorAll('.pb-cell')].filter((c) => c.dataset.lane === cell.dataset.lane); const ci = cells.indexOf(cell);
    if (e.altKey) {
      const g = groups.find((x) => x.key === cell.dataset.lane); const lane = g && g.key !== 'all' ? g : null; const id = (n) => n?.dataset.id || null;
      if (e.key === 'ArrowUp' && i > 0) P.moveCards([cur], cell.dataset.col, { beforeId: id(inCell[i - 1]) }, null);
      else if (e.key === 'ArrowDown' && i < inCell.length - 1) P.moveCards([cur], cell.dataset.col, inCell[i + 2] ? { beforeId: id(inCell[i + 2]) } : { afterId: id(inCell[i + 1]) }, null);
      else if ((e.key === 'ArrowLeft' && ci > 0) || (e.key === 'ArrowRight' && ci < cells.length - 1)) {
        const to = cells[ci + (e.key === 'ArrowLeft' ? -1 : 1)]; const cs = [...to.querySelectorAll('.pb-card')];
        P.moveCards([cur], to.dataset.col, cs[i] ? { beforeId: id(cs[i]) } : { afterId: id(cs[cs.length - 1]) }, lane);
      } else return false;
      requestAnimationFrame(() => scrollTo(cur)); return true;
    }
    let next = null;
    if (e.key === 'ArrowUp') next = inCell[i - 1]; else if (e.key === 'ArrowDown') next = inCell[i + 1];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { for (let k = ci + (e.key === 'ArrowLeft' ? -1 : 1); k >= 0 && k < cells.length; k += e.key === 'ArrowLeft' ? -1 : 1) { const cs = [...cells[k].querySelectorAll('.pb-card')]; if (cs.length) { next = cs[Math.min(i, cs.length - 1)]; break; } } }
    else return false;
    if (next) { P.select([next.dataset.id]); scrollTo(next.dataset.id); } return true;
  }
  function scrollTo(id) { el.querySelector(`.pb-card[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  function markSelection() { for (const c of el.querySelectorAll('.pb-card')) c.classList.toggle('sel', P.isSelected(c.dataset.id)); }

  return { el, render, keyNav, scrollTo, markSelection, openAdd, get adding() { return !!addOpen; } };
}
