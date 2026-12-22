// Small pieces shared by Enterprise Plan's views: avatars, due-date chips, labels, priority flags and task cards.
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as M from './model.js';

export function avatar(person, size = 22) {
  if (!person) return h('span.pav.none', { style: { width: size + 'px', height: size + 'px' }, title: 'No one assigned' }, icon('user', Math.round(size * 0.6)));
  return h('span.pav', { style: { width: size + 'px', height: size + 'px', background: person.color, fontSize: Math.round(size * 0.42) + 'px' }, title: person.name }, M.initials(person.name));
}
/** "Fri", "Today", "Dec 30" with a color for overdue / today / soon. */
export function dueChip(P, t, { withStart = false } = {}) {
  const plan = P.plan(); const now = P.now(); const done = M.isDone(plan, t); if (!t.due && !t.start) return null;
  const d = t.due || t.start; const n = M.diffDays(now, d);
  const cls = done ? 'done' : n < 0 && t.due ? 'over' : n === 0 ? 'today' : n <= 2 ? 'soon' : '';
  const text = (withStart && t.start && t.due && t.start !== t.due ? `${M.niceDate(t.start, now)} – ` : '') + M.niceDate(d, now) + (t.time ? ' ' + M.niceTime(t.time) : '');
  return h('span.pdue' + (cls ? '.' + cls : ''), { title: (t.start && t.due ? `${M.longDate(t.start)} to ${M.longDate(t.due)}` : (t.due ? 'Due ' : 'Starts ') + M.longDate(d)) + (t.repeat ? ' · ' + M.repeatText(t.repeat) : '') }, icon(t.repeat ? 'repeat' : t.milestone ? 'diamond' : 'calendar', 12), text);
}
export function labelPills(P, t, { max = 4 } = {}) {
  const plan = P.plan(); const ls = t.labels.map((id) => M.labelById(plan, id)).filter(Boolean); if (!ls.length) return null;
  return h('div.pl-pills', ls.slice(0, max).map((l) => h('span.pl-pill', { style: { '--c': l.color } }, l.name)), ls.length > max ? h('span.pl-pill.more', `+${ls.length - max}`) : null);
}
export function priorityFlag(t, size = 13) {
  if (!t.priority) return null; const p = M.PRIORITIES[t.priority];
  return h('span.pflag', { style: { color: p.color }, title: p.name + ' priority' }, icon(t.priority >= 4 ? 'flag-triangle-right' : 'flag', size));
}
export function checkBtn(P, t, size = 16) {
  const done = M.isDone(P.plan(), t);
  return h('button.p-check' + (done ? '.on' : ''), { type: 'button', title: done ? 'Mark as not done' : 'Mark as done', style: { width: size + 'px', height: size + 'px', '--c': M.PRIORITIES[t.priority].color }, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); P.setDone(t.id, !done); } }, done ? icon('check', size - 5) : null);
}
/** The card used on the board (and in popovers). */
export function card(P, t, { lane } = {}) {
  const plan = P.plan(); const done = M.isDone(plan, t); const block = M.blockers(plan, t); const prog = M.progressOf(t);
  const meta = [dueChip(P, t, { withStart: true })];
  if (t.checklist.length) meta.push(h('span.pmeta' + (prog === 1 ? '.full' : ''), { title: 'Checklist' }, icon('list-checks', 12), `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`));
  if (t.notes.trim()) meta.push(h('span.pmeta', { title: 'Has notes' }, icon('file-text', 12)));
  if (t.comments.length) meta.push(h('span.pmeta', { title: 'Comments' }, icon('message-square', 12), String(t.comments.length)));
  if (block.length && !done) meta.push(h('span.pmeta.wait', { title: 'Waiting for: ' + block.map((b) => b.title).join(', ') }, icon('lock', 12), 'Waiting'));
  return h('div.pb-card' + (done ? '.done' : '') + (P.isSelected(t.id) ? '.sel' : '') + (block.length && !done ? '.blocked' : ''), { dataset: { id: t.id, lane: lane || '' }, tabIndex: -1 },
    labelPills(P, t),
    h('div.pb-card-title', checkBtn(P, t), h('span.pb-card-text', t.title)),
    meta.some(Boolean) || t.who || t.priority ? h('div.pb-card-meta', ...meta.filter(Boolean), h('span.spacer'), priorityFlag(t), t.who ? avatar(M.personById(plan, t.who), 22) : null) : null);
}
/** Live chips under a quick-add box showing what was understood ("Due Fri", "High", "@Sam"). Click a chip to keep that text as typed. */
export function parseChips(parsed, onSkip) {
  const ic = { due: 'calendar', start: 'calendar', dates: 'calendar-range', priority: 'flag', who: 'user', label: 'tag', time: 'clock', repeat: 'repeat' };
  return h('div.pq-chips', parsed.found.map((f) => h('button.pq-chip', { type: 'button', title: f.text ? `Understood “${f.text}”. Click to keep it as text instead.` : 'Understood', onmousedown: (e) => e.preventDefault(), onclick: () => onSkip?.(f.kind) }, icon(ic[f.kind] || 'sparkles', 11), h('span', f.label), f.text ? icon('x', 10) : null)));
}
