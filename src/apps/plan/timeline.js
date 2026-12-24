// Enterprise Plan's timeline: a Gantt chart. Drag bars to move them, drag their ends to change dates, drag the dot
// at the end of a bar onto another bar to link them (the second waits for the first), and draw on an empty row to
// give a task dates. With "Keep links" on, moving a task also moves everything that waits for it.
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { segmented, toggle, button } from '../../core/ui.js';
import * as M from './model.js';
import { avatar, checkBtn } from './parts.js';

const NS = 'http://www.w3.org/2000/svg';
const W = { day: 40, week: 18, month: 6, year: 2.2 };
const ROW = 36;
/** Width of the task names column: narrower on phones (the same breakpoint as plan-css.js). */
const namesW = () => (innerWidth <= 760 ? 150 : 290);

export function createTimeline(P) {
  const el = h('div.pt');
  const top = h('div.pt-top'); const scroller = h('div.pt-scroll', { tabIndex: -1 }); el.append(top, scroller);
  let origin = null, end = null, dayW = 18, rows = [], yOf = new Map(), linkSel = null, first = true, crit = new Set(), lastZoom = null;
  const xOf = (d) => M.diffDays(origin, d) * dayW;
  const chartRect = () => scroller.querySelector('.pt-chart').getBoundingClientRect();

  function renderTop() {
    const plan = P.plan();
    const zoom = segmented({ options: [{ value: 'day', label: 'Days' }, { value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }, { value: 'year', label: 'Year' }], value: plan.zoom || 'week', onChange: (v) => { P.setView({ zoom: v }); } });
    clear(top).append(
      button({ label: 'Today', size: 'sm', onClick: () => scrollToDate(P.now(), 0.3, true) }),
      h('span.pt-range', origin ? `${M.monthName(M.parseD(origin).getMonth(), true)} ${M.parseD(origin).getFullYear()} – ${M.monthName(M.parseD(end).getMonth(), true)} ${M.parseD(end).getFullYear()}` : ''),
      h('span.spacer'),
      toggle({ value: plan.linkMove !== false, label: 'Keep links', title: 'When you move a task, tasks that wait for it move too', onChange: (v) => P.setView({ linkMove: v }, true) }),
      toggle({ value: !!plan.critical, label: 'Critical path', title: 'Highlight the tasks that decide when the plan finishes', onChange: (v) => P.setView({ critical: v }) }),
      zoom);
  }

  function range(plan, tasks) {
    const now = P.now(); let a = now, b = now;
    for (const t of tasks) { const sp = M.spanOf(t); if (sp) { if (sp[0] < a) a = sp[0]; if (sp[1] > b) b = sp[1]; } }
    const z = plan.zoom || 'week'; const pad = { day: [7, 28], week: [14, 56], month: [31, 150], year: [62, 400] }[z];
    a = M.addDays(a, -pad[0]); b = M.addDays(b, pad[1]);
    a = z === 'month' || z === 'year' ? M.startOfMonth(a) : M.startOfWeek(a, P.ws());
    return [a, b];
  }

  function buildRows(plan, vis) {
    const by = P.groupBy(); const out = [];
    for (const g of M.groupsOf(plan, vis, by)) {
      if (by !== 'none' && !g.tasks.length) continue;
      if (by !== 'none') out.push({ type: 'group', g });
      const dated = g.tasks.filter((t) => M.spanOf(t)).sort((a, b) => M.spanOf(a)[0].localeCompare(M.spanOf(b)[0]) || M.spanOf(a)[1].localeCompare(M.spanOf(b)[1]) || a.created - b.created);
      const undated = M.sortTasks(g.tasks.filter((t) => !M.spanOf(t)), 'col', 1, plan);
      for (const t of dated) out.push({ type: 'task', t });
      if (undated.length) { out.push({ type: 'nodates', n: undated.length }); for (const t of undated) out.push({ type: 'task', t, undated: true }); }
    }
    out.push({ type: 'add' }); return out;
  }

  function colorOf(plan, t) {
    const l = t.labels.map((id) => M.labelById(plan, id)).find(Boolean); if (l) return l.color;
    const ci = plan.cols.findIndex((c) => c.id === t.col); return ci <= 0 ? plan.color || '#4f86ff' : plan.cols[ci].color;
  }

  function render() {
    const plan = P.plan(); if (!plan) return;
    const vw = Math.max(0, scroller.clientWidth - namesW());
    const anchor = origin && vw ? M.addDays(origin, Math.round((scroller.scrollLeft + vw / 2) / dayW)) : null; const y0 = scroller.scrollTop;
    dayW = W[plan.zoom] || W.week; const vis = P.visible();
    [origin, end] = range(plan, vis); const nDays = M.diffDays(origin, end) + 1; const chartW = nDays * dayW;
    rows = buildRows(plan, vis); yOf = new Map(); crit = plan.critical ? M.criticalSet(plan) : new Set();
    rows.forEach((r, i) => { if (r.type === 'task') yOf.set(r.t.id, i * ROW); });
    renderTop();

    const head = h('div.pt-head', h('div.pt-corner', h('b', 'Task'), h('span.dim', `${vis.length}`)), scale(plan, chartW));
    const names = h('div.pt-names', ...rows.map((r) => nameRow(plan, r)));
    const chart = h('div.pt-chart', { style: { width: chartW + 'px', height: rows.length * ROW + 'px' } });
    if (plan.zoom === 'day' || plan.zoom === 'week' || !plan.zoom) {
      for (let i = 0; i < nDays; i++) { const d = M.addDays(origin, i); const w = M.dow(d); if (w === 6 || (w === 0 && i === 0)) chart.append(h('div.pt-we', { style: { left: i * dayW + 'px', width: (w === 6 ? 2 : 1) * dayW + 'px' } })); }
    } else { for (let d = origin; d <= end; d = M.addMonths(M.startOfMonth(d), 1)) chart.append(h('div.pt-mline', { style: { left: xOf(M.startOfMonth(d)) + 'px' } })); }
    rows.forEach((r, i) => { if (r.type !== 'task') chart.append(h('div.pt-grow' + (r.type === 'add' ? '.add' : ''), { style: { top: i * ROW + 'px' } })); else if (P.isSelected(r.t.id)) chart.append(h('div.pt-selrow', { style: { top: i * ROW + 'px' } })); });
    const now = P.now(); if (now >= origin && now <= end) chart.append(h('div.pt-today', { style: { left: xOf(now) + dayW / 2 + 'px' }, title: 'Today' }));
    chart.append(links(plan, chartW, rows.length * ROW));
    rows.forEach((r) => { if (r.type === 'task' && M.spanOf(r.t)) chart.append(bar(plan, r.t, yOf.get(r.t.id))); });
    const body = h('div.pt-body', names, chart);
    clear(scroller).append(h('div.pt-inner', { style: { width: namesW() + chartW + 'px' } }, head, body));
    scroller.scrollTop = y0;
    const zoomed = lastZoom && lastZoom !== (plan.zoom || 'week'); lastZoom = plan.zoom || 'week';
    if (first && vw) { scrollToDate(firstDate(plan, vis), 0.15); first = false; }
    else if (anchor) {
      // After a zoom change keep looking at the same date, unless that date is outside the tasks (then show them).
      let a = anchor; const sel = [...P.selected()].map((id) => M.taskById(plan, id)).find((t) => t && M.spanOf(t));
      if (zoomed && sel) a = M.spanOf(sel)[0];
      else if (zoomed) { const sp = vis.map((t) => M.spanOf(t)).filter(Boolean); const lo = sp.length ? sp.map((x) => x[0]).sort()[0] : P.now(), hi = sp.length ? sp.map((x) => x[1]).sort().pop() : P.now(); if (a < lo || a > hi) a = P.now() >= lo && P.now() <= hi ? P.now() : lo; }
      scroller.scrollLeft = xOf(a) - vw / 2;
    }
  }
  function firstDate(plan, vis) { const now = P.now(); const starts = vis.map((t) => M.spanOf(t)?.[0]).filter(Boolean).sort(); return starts.length && starts[0] > now ? starts[0] : now; }

  function scale(plan, chartW) {
    const z = plan.zoom || 'week'; const s = h('div.pt-scale', { style: { width: chartW + 'px' } }); const now = P.now();
    const lab = (row, x, w, text, cls = '') => s.append(h('div.pt-lab.r' + row + (cls ? '.' + cls : ''), { style: { left: x + 'px', width: w + 'px' } }, h('span', text)));
    if (z === 'day' || z === 'week') {
      for (let d = origin; d <= end;) { const me = M.minD(M.endOfMonth(d), end); const dt = M.parseD(d); lab(1, xOf(d), (M.diffDays(d, me) + 1) * dayW, `${M.monthName(dt.getMonth())} ${dt.getFullYear()}`); d = M.addDays(me, 1); }
      if (z === 'day') for (let d = origin; d <= end; d = M.addDays(d, 1)) { const dt = M.parseD(d); lab(2, xOf(d), dayW, `${M.dayName(dt.getDay(), true)[0]} ${dt.getDate()}`, [d === now && 'now', [0, 6].includes(dt.getDay()) && 'we'].filter(Boolean).join('.')); }
      else for (let d = origin; d <= end; d = M.addDays(d, 7)) { const dt = M.parseD(d); lab(2, xOf(d), 7 * dayW, `${M.monthName(dt.getMonth(), true)} ${dt.getDate()}`, now >= d && now < M.addDays(d, 7) ? 'now' : ''); }
    } else {
      for (let d = origin; d <= end;) { const ye = M.minD(d.slice(0, 4) + '-12-31', end); lab(1, xOf(d), (M.diffDays(d, ye) + 1) * dayW, d.slice(0, 4)); d = M.addDays(ye, 1); }
      for (let d = origin; d <= end; d = M.addMonths(M.startOfMonth(d), 1)) { const me = M.minD(M.endOfMonth(d), end); const dt = M.parseD(d); lab(2, xOf(d), (M.diffDays(d, me) + 1) * dayW, M.monthName(dt.getMonth(), z === 'year'), now.slice(0, 7) === d.slice(0, 7) ? 'now' : ''); }
    }
    if (now >= origin && now <= end) s.append(h('div.pt-nowmark', { style: { left: xOf(now) + dayW / 2 + 'px' }, title: 'Today, ' + M.longDate(now) }));
    return s;
  }

  function nameRow(plan, r) {
    if (r.type === 'group') return h('div.pt-nrow.pt-ngroup', h('span.pb-dot', { style: { background: r.g.color } }), h('b', r.g.name), h('span.pb-count', String(r.g.tasks.length)));
    if (r.type === 'nodates') return h('div.pt-nrow.pt-nsub', icon('calendar-x', 13), h('span', `No dates yet (${r.n}). Drag across a row to schedule it.`));
    if (r.type === 'add') return h('div.pt-nrow.pt-nadd', h('button', { type: 'button', onclick: () => P.newTask() }, icon('plus', 14), 'Add task'));
    const t = r.t; const done = M.isDone(plan, t);
    return h('div.pt-nrow' + (done ? '.done' : '') + (P.isSelected(t.id) ? '.sel' : '') + (crit.has(t.id) ? '.crit' : ''), { dataset: { id: t.id } }, checkBtn(P, t, 16), t.milestone ? h('span.pt-nms', icon('diamond', 12)) : null, h('span.pt-ntitle', { title: t.title }, t.title), t.who ? avatar(M.personById(plan, t.who), 20) : null);
  }

  function bar(plan, t, y) {
    const sp = M.spanOf(t); const done = M.isDone(plan, t); const x0 = xOf(sp[0]); const w = (M.diffDays(sp[0], sp[1]) + 1) * dayW; const c = colorOf(plan, t);
    const tip = `${t.title}\n${sp[0] === sp[1] ? M.longDate(sp[1]) : `${M.longDate(sp[0])} to ${M.longDate(sp[1])} (${M.diffDays(sp[0], sp[1]) + 1} days)`}`;
    const cls = (done ? '.done' : '') + (P.isSelected(t.id) ? '.sel' : '') + (crit.has(t.id) ? '.crit' : '') + (M.blockers(plan, t).length && !done ? '.wait' : '');
    const dot = h('span.pt-dot', { dataset: { h: 'link' }, title: 'Drag onto another task to make it wait for this one' });
    if (t.milestone) return h('div.pt-ms' + cls, { dataset: { id: t.id }, title: tip, style: { left: x0 + dayW / 2 - 10 + 'px', top: y + ROW / 2 - 10 + 'px', '--c': c } }, h('span.pt-ms-d'), h('span.pt-bar-out', t.title), dot);
    const prog = done ? 1 : M.progressOf(t) || 0; const inside = w >= Math.min(220, t.title.length * 7 + 26);
    return h('div.pt-bar' + cls, { dataset: { id: t.id }, title: tip, style: { left: x0 + 1 + 'px', width: Math.max(8, w - 2) + 'px', top: y + 7 + 'px', '--c': c } },
      prog ? h('span.pt-prog', { style: { width: prog * 100 + '%' } }) : null,
      inside ? h('span.pt-bar-text', done ? '✓ ' + t.title : t.title) : null,
      h('span.pt-h.l', { dataset: { h: 'l' }, title: 'Drag to change the start' }), h('span.pt-h.r', { dataset: { h: 'r' }, title: 'Drag to change the end' }), dot,
      inside ? null : h('span.pt-bar-out', t.title));
  }

  function links(plan, w, hgt) {
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'pt-links'); svg.setAttribute('width', w); svg.setAttribute('height', hgt);
    const mk = (id) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 z"/></marker>`;
    svg.innerHTML = `<defs>${mk('pt-arrow')}${mk('pt-arrow-bad')}${mk('pt-arrow-crit')}${mk('pt-arrow-sel')}</defs>`;
    for (const t of plan.tasks) {
      if (!yOf.has(t.id) || !M.spanOf(t)) continue;
      for (const d of t.deps) {
        const p = M.taskById(plan, d); if (!p || !yOf.has(p.id) || !M.spanOf(p)) continue;
        const ps = M.spanOf(p), ts = M.spanOf(t);
        const x1 = p.milestone ? xOf(ps[1]) + dayW / 2 + 10 : xOf(ps[1]) + dayW, y1 = yOf.get(p.id) + ROW / 2, x2 = t.milestone ? xOf(ts[0]) + dayW / 2 - 11 : xOf(ts[0]) + 1, y2 = yOf.get(t.id) + ROW / 2;
        const bad = !M.isDone(plan, p) && ts[0] <= ps[1] && !p.milestone;
        const dd = x2 - x1 >= 16 ? `M${x1} ${y1} H${x1 + Math.min(12, (x2 - x1) / 2)} V${y2} H${x2 - 2}` : `M${x1} ${y1} h8 V${y1 + (y2 > y1 ? ROW / 2 : -ROW / 2)} H${x2 - 12} V${y2} H${x2 - 2}`;
        const on = linkSel && linkSel.from === p.id && linkSel.to === t.id;
        const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'pt-link' + (bad ? ' bad' : '') + (on ? ' sel' : '') + (crit.has(p.id) && crit.has(t.id) ? ' crit' : ''));
        g.dataset.from = p.id; g.dataset.to = t.id;
        const isCrit = crit.has(p.id) && crit.has(t.id); const arrow = on ? 'pt-arrow-sel' : bad ? 'pt-arrow-bad' : isCrit ? 'pt-arrow-crit' : 'pt-arrow';
        g.innerHTML = `<path class="hit" d="${dd}"/><path class="ln" d="${dd}" marker-end="url(#${arrow})"/>`;
        const title = document.createElementNS(NS, 'title'); title.textContent = `“${t.title}” waits for “${p.title}”${bad ? ' (it starts before that ends)' : ''}. Click to select, Delete removes the link.`; g.append(title);
        svg.append(g);
      }
    }
    return svg;
  }

  /* ---------------- Dragging ---------------- */
  let tipEl = null;
  const showTip = (x, y, text) => { if (!tipEl) { tipEl = h('div.pt-tip'); document.body.append(tipEl); } tipEl.textContent = text; tipEl.style.left = x + 14 + 'px'; tipEl.style.top = y + 16 + 'px'; };
  const hideTip = () => { tipEl?.remove(); tipEl = null; };
  const spanText = (a, b) => (a === b ? M.longDate(a) : `${M.niceDate(a, P.now())} – ${M.niceDate(b, P.now())} · ${M.diffDays(a, b) + 1} days`);

  scroller.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const nrow = e.target.closest('.pt-nrow[data-id]'); if (nrow) { if (!e.target.closest('button')) P.click(nrow.dataset.id, e); return; }
    const chart = e.target.closest('.pt-chart'); if (!chart) return;
    const b = e.target.closest('.pt-bar, .pt-ms'); if (b) { barDown(e, b); return; }
    const lk = e.target.closest('.pt-link'); if (lk) { linkSel = { from: lk.dataset.from, to: lk.dataset.to }; P.select([]); render(); return; }
    const r = chartRect(); const ri = Math.floor((e.clientY - r.top) / ROW); const row = rows[ri];
    if (linkSel) { linkSel = null; render(); }
    if (row?.type === 'task' && !M.spanOf(row.t)) drawSpan(e, row.t, ri); else P.select([]);
  });
  scroller.addEventListener('dblclick', (e) => { const b = e.target.closest('.pt-bar, .pt-ms, .pt-nrow[data-id]'); if (b && !e.target.closest('button')) P.open(b.dataset.id); });
  scroller.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.pt-bar, .pt-ms, .pt-nrow[data-id]'); if (b) { P.taskMenu(e, b.dataset.id); return; }
    const lk = e.target.closest('.pt-link'); if (lk) { linkSel = { from: lk.dataset.from, to: lk.dataset.to }; render(); P.linkMenu(e, lk.dataset.from, lk.dataset.to); }
  });

  function barDown(e, b) {
    const plan = P.plan(); const t = M.taskById(plan, b.dataset.id); if (!t) return; const mode = e.target.dataset.h || 'move';
    if (mode === 'link') { e.preventDefault(); linkDrag(e, t, b); return; }
    const sp = M.spanOf(t); const sx = e.clientX; let moved = false, delta = 0; const x0 = parseFloat(b.style.left), w0 = parseFloat(b.style.width);
    const span = () => {
      if (mode === 'l') { const a = M.minD(M.addDays(sp[0], delta), sp[1]); return [a, sp[1]]; }
      if (mode === 'r') { const z = M.maxD(M.addDays(sp[1], delta), sp[0]); return [sp[0], z]; }
      return [M.addDays(sp[0], delta), M.addDays(sp[1], delta)];
    };
    const move = (ev) => {
      const dx = ev.clientX - sx; if (!moved && Math.abs(dx) < 4) return; moved = true; b.classList.add('dragging'); delta = Math.round(dx / dayW);
      const [a, z] = span();
      if (t.milestone) b.style.left = xOf(z) + dayW / 2 - 10 + 'px';
      else { b.style.left = xOf(a) + 1 + 'px'; b.style.width = Math.max(8, (M.diffDays(a, z) + 1) * dayW - 2) + 'px'; }
      showTip(ev.clientX, ev.clientY, spanText(a, z));
      const r = scroller.getBoundingClientRect(); scroller.scrollLeft += ev.clientX > r.right - 40 ? 12 : ev.clientX < r.left + namesW() + 40 ? -12 : 0;
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); hideTip();
      if (!moved) { P.click(t.id, ev); return; }
      if (!delta) { b.style.left = x0 + 'px'; b.style.width = w0 + 'px'; b.classList.remove('dragging'); return; }
      const [a, z] = span();
      if (mode === 'move') P.shiftTasks(P.isSelected(t.id) ? [...P.selected()] : [t.id], delta);
      else P.setDates(t.id, a, z, mode === 'l' ? 'Change start date' : 'Change end date');
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  function drawSpan(e, t, ri) {
    const r = chartRect(); const d0 = M.addDays(origin, Math.floor((e.clientX - r.left) / dayW)); let d1 = d0;
    const ghost = h('div.pt-bar.ghost', { style: { left: xOf(d0) + 1 + 'px', width: dayW - 2 + 'px', top: ri * ROW + 7 + 'px', '--c': colorOf(P.plan(), t) } }); scroller.querySelector('.pt-chart').append(ghost);
    const move = (ev) => {
      const rr = chartRect(); d1 = M.addDays(origin, Math.floor((ev.clientX - rr.left) / dayW)); const [a, z] = d0 <= d1 ? [d0, d1] : [d1, d0];
      ghost.style.left = xOf(a) + 1 + 'px'; ghost.style.width = (M.diffDays(a, z) + 1) * dayW - 2 + 'px'; showTip(ev.clientX, ev.clientY, spanText(a, z));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); hideTip(); ghost.remove(); const [a, z] = d0 <= d1 ? [d0, d1] : [d1, d0]; P.setDates(t.id, a, z, 'Schedule task'); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  function linkDrag(e, t, b) {
    const svg = scroller.querySelector('.pt-links'); const r = chartRect(); const br = b.getBoundingClientRect();
    const x1 = br.right - r.left, y1 = br.top + br.height / 2 - r.top; const path = document.createElementNS(NS, 'path'); path.setAttribute('class', 'pt-temp'); svg.append(path);
    let over = null;
    const move = (ev) => {
      const rr = chartRect(); const x2 = ev.clientX - rr.left, y2 = ev.clientY - rr.top; path.setAttribute('d', `M${x1} ${y1} C${x1 + 40} ${y1} ${x2 - 40} ${y2} ${x2} ${y2}`);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.pt-bar, .pt-ms, .pt-nrow[data-id]'); const id = hit?.dataset.id;
      if (over && over !== hit) over.classList.remove('link-target'); over = id && id !== t.id ? hit : null; over?.classList.add('link-target');
      if (over) showTip(ev.clientX, ev.clientY, `“${M.taskById(P.plan(), id)?.title}” will wait for “${t.title}”`); else hideTip();
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); path.remove(); hideTip();
      if (over) { over.classList.remove('link-target'); P.link(t.id, over.dataset.id); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  function scrollToDate(d, frac = 0.3, smooth = false) {
    if (!origin) return; const vw = scroller.clientWidth - namesW(); const x = Math.max(0, xOf(d) - vw * frac);
    if (smooth) scroller.scrollTo({ left: x, behavior: 'smooth' }); else scroller.scrollLeft = x;
  }
  function keyNav(e) {
    const ids = rows.filter((r) => r.type === 'task').map((r) => r.t.id); if (!ids.length) return false; const sel = [...P.selected()];
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sel.length) { P.shiftTasks(sel.filter((id) => M.spanOf(M.taskById(P.plan(), id) || {})), e.key === 'ArrowLeft' ? -1 : 1); return true; }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
    const i = sel.length ? ids.indexOf(sel[sel.length - 1]) : -1; const next = ids[Math.max(0, Math.min(ids.length - 1, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))];
    P.select([next]); scrollTo(next); return true;
  }
  function scrollTo(id) {
    const y = yOf.get(id); if (y == null) return; const top = scroller.scrollTop, hgt = scroller.clientHeight - 60;
    if (y < top) scroller.scrollTop = y; else if (y + ROW > top + hgt) scroller.scrollTop = y + ROW - hgt;
    const t = M.taskById(P.plan(), id); const sp = t && M.spanOf(t); if (sp) { const x = xOf(sp[0]); const vw = scroller.clientWidth - namesW(); if (x < scroller.scrollLeft || x > scroller.scrollLeft + vw - 80) scrollToDate(sp[0], 0.25); }
  }
  function deleteSelectedLink() {
    if (!linkSel) return false; const { from, to } = linkSel; linkSel = null; P.unlink(from, to); return true;
  }
  const clearLink = () => { if (!linkSel) return false; linkSel = null; render(); return true; };
  return { el, render, keyNav, scrollTo, markSelection: render, deleteSelectedLink, clearLink, today: () => scrollToDate(P.now(), 0.3, true), get hasLink() { return !!linkSel; } };
}
