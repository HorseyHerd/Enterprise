// Enterprise Plan's planning helpers. "Break a goal into tasks" works without any AI model, from built-in step
// lists for common kinds of goals; with a model set up, the model writes the steps instead. Either way the user
// sees the suggested tasks first and picks which to add: the AI suggests, the user decides.
import * as M from './model.js';

// [pattern, steps]. A step is [title, days, options]; options: par (runs alongside the step before it), m (milestone), ck (checklist).
const KB = [
  [/\b(hir(e|ing)|recruit|new (team )?member)\b/i, [['Write the role description', 2], ['Post the job', 1], ['Review applications', 5], ['First interviews', 5], ['Final interviews', 4], ['Make an offer', 2], ['Prepare onboarding', 3, { par: 1 }], ['First day', 0, { m: 1 }]]],
  [/\b(job|career|r[eé]sum[eé]|cv|interview)\b/i, [['Update your résumé', 2, { ck: ['Latest role and results', 'Skills', 'Ask someone to read it'] }], ['List the roles and companies you want', 1], ['Apply to the first batch', 7], ['Practice interview answers', 3, { par: 1 }], ['Follow up on applications', 2], ['Compare offers and decide', 2], ['Decision made', 0, { m: 1 }]]],
  [/\b(web ?site|site|landing page|web ?page|portfolio|online store)\b/i, [['Decide the goal and who it’s for', 1], ['Collect the content: text, photos, logo', 3], ['Sketch the pages', 2], ['Design the look', 3], ['Build the pages', 5], ['Set up the domain and hosting', 1, { par: 1 }], ['Test on phones and computers', 2], ['Launch the site', 0, { m: 1 }], ['Share it and ask for feedback', 2]]],
  [/\b(game)\b/i, [['Write the idea in one paragraph', 1], ['Make a tiny playable prototype', 4], ['Playtest with a friend', 1], ['Build the levels', 10], ['Add art and sound', 7, { par: 1 }], ['Test and fix bugs', 4], ['Release', 0, { m: 1 }]]],
  [/\b(app|software|feature|tool|api|plugin|extension)\b/i, [['Write down the problem and who it’s for', 1], ['List the must-have features', 1], ['Sketch the screens', 2], ['Build the first version', 8], ['Test with a few people', 3], ['Fix what they found', 3], ['Release', 0, { m: 1 }], ['Collect feedback for the next version', 3]]],
  [/\b(wedding|party|event|meetup|conference|birthday|celebration|reunion|gala|festival|fundraiser|workshop|offsite|retreat|summit|dinner|banquet|shower|graduation|anniversary|ceremony|concert|show)\b/i, [['Set the budget', 1], ['Pick the date and make the guest list', 2], ['Book the venue', 3], ['Send invitations', 1], ['Plan food and drinks', 4], ['Arrange music and decorations', 4, { par: 1 }], ['Confirm guests and final numbers', 2], ['Day-before preparations', 1, { ck: ['Confirm times with the venue', 'Pick up supplies', 'Charge speakers and lights'] }], ['Event day', 0, { m: 1 }], ['Send thank-you notes', 1]]],
  [/\b(mov(e|ing)|relocat\w*|new (apartment|house|home|flat))\b/i, [['Set the moving date and budget', 1], ['Book movers or a van', 1], ['Declutter: sell, donate or toss', 5], ['Collect boxes and tape', 1, { par: 1 }], ['Pack room by room', 7, { ck: ['Kitchen', 'Bedrooms', 'Living room', 'Label every box'] }], ['Change your address and set up utilities', 2, { par: 1 }], ['Moving day', 0, { m: 1 }], ['Unpack the essentials', 2], ['Clean the old place and return the keys', 1]]],
  [/\b(exam|test|study|studying|learn|course|certificat\w*|class|quiz|finals)\b/i, [['List the topics to cover', 1], ['Gather the study materials', 1], ['Make a study schedule', 1], ['Study topic by topic', 10], ['Practice with past questions', 4], ['Review your weak spots', 3], ['Rest the day before', 1], ['Exam day', 0, { m: 1 }]]],
  [/\b(launch|product|release|campaign|marketing|promot\w*|announce\w*)\b/i, [['Define the goal and who it’s for', 1], ['Write the main message', 2], ['Make the launch materials', 5], ['Set up the channels (email, social, website)', 2, { par: 1 }], ['Tell early supporters first', 2], ['Launch day', 0, { m: 1 }], ['Follow up and measure the results', 3]]],
  [/\b(book|novel|write|writing|article|blog|essay|thesis|paper|report|newsletter|speech)\b/i, [['Pick the topic and angle', 1], ['Research and collect notes', 5], ['Make an outline', 2], ['Write the first draft', 10], ['Take a break, then revise', 4], ['Get feedback', 3], ['Final edit and proofread', 2], ['Publish or hand it in', 0, { m: 1 }]]],
  [/\b(trip|vacation|holiday|travel|journey|honeymoon|road ?trip)\b/i, [['Choose the destination and dates', 2], ['Set the budget', 1], ['Book transport', 1], ['Book places to stay', 1], ['Plan things to do', 2], ['Check passports, visas and insurance', 1, { par: 1 }], ['Pack', 1, { ck: ['Documents', 'Chargers', 'Medicine', 'Clothes for the weather'] }], ['Departure', 0, { m: 1 }]]],
  [/\b(renovat\w*|remodel\w*|kitchen|bathroom|garden|redecorat\w*|paint|repair|build a|deck|extension)\b/i, [['Decide what to change and set a budget', 2], ['Collect ideas and measure', 2], ['Get quotes from contractors', 5], ['Choose the materials', 3], ['Order the materials', 1], ['Prepare the space', 1], ['Do the work', 10], ['Clean up and check the result', 1]]],
  [/\b(fitness|marathon|5k|10k|race|run|running|workout|training|lose weight|gym|strength)\b/i, [['Set a clear goal and a date', 1], ['Plan your weekly workouts', 1], ['Weeks 1–2: build the habit', 14], ['Weeks 3–4: step it up', 14], ['Check your progress', 1], ['Weeks 5–6: get to your goal', 14], ['Rest and recover', 4], ['Goal day', 0, { m: 1 }]]],
  [/\b(video|film|movie|youtube|vlog|podcast|episode|documentary|short)\b/i, [['Pick the idea', 1], ['Write the script or outline', 2], ['Plan the shoot', 1], ['Record', 2], ['Edit', 4], ['Add music, titles and captions', 2], ['Review and polish', 1], ['Publish', 0, { m: 1 }], ['Share and promote it', 2]]],
  [/\b(business|startup|shop|store|company|side hustle|brand)\b/i, [['Describe the idea and your customers', 2], ['Look at similar businesses', 3], ['Work out costs and prices', 2], ['Register the business', 3], ['Set up a way to sell and get paid', 4], ['Make the first products or offers', 7, { par: 1 }], ['Tell people about it', 5], ['Open for business', 0, { m: 1 }]]],
  [/\b(clean\w*|declutter\w*|organi[sz]e|garage|closet|attic|basement|tidy)\b/i, [['Pick one area to start with', 1], ['Get bags and boxes', 1], ['Sort everything: keep, donate, toss', 3], ['Clean the space', 1], ['Organize what’s left', 2], ['Take donations and recycling away', 1]]],
  [/\b(budget|sav(e|ing) money|finance|taxes|debt|retire\w*|invest\w*)\b/i, [['Collect your statements', 1], ['List income and expenses', 1], ['Set your goals', 1], ['Make the budget', 1], ['Set up automatic saving', 1], ['Review after a month', 1, { after: 30 }]]],
];
const GENERIC = [['Write down what “done” looks like', 1], ['List everything you’ll need', 1], ['Break the work into steps', 1], ['Do the first step', 3], ['Check progress and adjust', 1], ['Finish the rest', 5], ['Done', 0, { m: 1 }], ['Look back: what went well?', 1]];

/** Reads a goal like "Plan a launch party for May 5": {goal, deadline}. */
export function readGoal(text, now = M.today(), ws = 1) {
  const q = M.parseQuick(text, { now, ws, skip: ['who', 'label', 'priority', 'time', 'repeat'] });
  return { goal: q.title.replace(/\s+(for|by|on|before|until)$/i, '').trim() || text.trim(), deadline: q.due && q.due > now ? q.due : null };
}

/** Suggested tasks for a goal without AI. Returns [{title, days, after: [indexes], milestone, checklist}]. */
export function breakdownLocal(goal) {
  const hit = KB.find(([rx]) => rx.test(goal)); const steps = hit ? hit[1] : GENERIC;
  return steps.map(([title, days, o = {}], i) => {
    let after = i ? [i - 1] : [];
    if (o.par && i > 1) after = [i - 2]; // alongside the step before: waits for the same thing
    if (!o.par && i > 1 && steps[i - 1][2]?.par) after = [i - 1, i - 2]; // after two parallel steps: waits for both
    return { title, days, after, milestone: !!o.m, checklist: o.ck || [], gap: o.after || 0 };
  });
}

/** Dates for suggested steps, from `start`. With a deadline, the last milestone ("Event day") lands on it and the
 *  steps before it are fitted to end the day before (squeezed, or stretched up to 2.5x). Returns copies with start/due. */
export function scheduleSteps(steps, start = M.today(), deadline = null) {
  const out = steps.map((s) => ({ ...s, days: Math.max(0, Math.round(s.days)) }));
  const mi = deadline ? out.map((s) => s.milestone).lastIndexOf(true) : -1;
  const place = (k, pin) => {
    const ends = [];
    out.forEach((s, i) => {
      const begin = s.after.filter((j) => j < i && ends[j]).map((j) => M.addDays(ends[j], (out[j].milestone ? 0 : 1) + Math.round((s.gap || 0) * k))).sort().pop() || start;
      const len = s.milestone ? 0 : Math.max(1, Math.round(s.days * k));
      s.start = s.milestone || len <= 1 ? null : begin; s.due = M.addDays(begin, Math.max(0, len - 1));
      if (pin && i === mi) { s.start = null; s.due = pin; }
      ends[i] = s.due;
    });
    return ends;
  };
  const endOf = (ends) => (mi >= 0 ? out[mi].after.map((j) => ends[j]).filter(Boolean).sort().pop() || start : ends.slice().sort().pop());
  const ends = place(1, null);
  if (deadline) {
    // Everything before the milestone should be finished the day before it.
    const target = mi >= 0 ? M.addDays(deadline, -1) : deadline;
    let k = Math.max(0.15, Math.min(2.5, Math.max(1, M.diffDays(start, target)) / Math.max(1, M.diffDays(start, endOf(ends)))));
    let e = place(k, mi >= 0 ? deadline : null);
    for (let n = 0; n < 25 && endOf(e) > target && k > 0.15; n++) { k = Math.max(0.15, k * 0.93); e = place(k, mi >= 0 ? deadline : null); }
  }
  return out;
}
/** Steps that end after the deadline (when even squeezed they don't fit). */
export const lateSteps = (steps, deadline) => (deadline ? steps.filter((s, i) => s.due > deadline && i <= Math.max(0, steps.map((x) => x.milestone).lastIndexOf(true))) : []);

export function breakdownPrompt(goal, { deadline, now = M.today(), plan } = {}) {
  return `Help someone plan. Break this goal into 5 to 12 concrete tasks, in the order they happen.

Goal: "${goal}"
Today: ${M.longDate(now)}.${deadline ? `\nDeadline: ${M.longDate(deadline)}.` : ''}${plan ? `\nIt goes into the plan "${plan.name}"${plan.tasks.length ? `, which already has: ${plan.tasks.slice(0, 15).map((t) => t.title).join('; ')}` : ''}.` : ''}

Reply with only a JSON array, nothing else. Each item:
{"title": "short task starting with a verb, at most 8 words", "days": how many days it takes (1-30, 0 for a single moment), "after": [0-based indexes of earlier tasks it must wait for], "milestone": true only for a single moment like "Launch day", "checklist": [0 to 4 short sub-steps]}
Make the tasks specific to this goal. Keep each one something a person can actually do.`;
}

/** Reads a model's answer into steps (or null when it isn't usable). */
export function parseBreakdown(text) {
  if (!text) return null; let arr = null; const a = text.indexOf('['), b = text.lastIndexOf(']');
  if (a >= 0 && b > a) { try { arr = JSON.parse(text.slice(a, b + 1)); } catch { try { arr = JSON.parse(text.slice(a, b + 1).replace(/,\s*([\]}])/g, '$1').replace(/[“”]/g, '"')); } catch { arr = null; } } }
  if (!Array.isArray(arr)) { // a plain list instead of JSON
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => /^([-*•]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, '').trim());
    if (lines.length < 2) return null; return lines.slice(0, 15).map((title, i) => ({ title: title.slice(0, 90), days: 2, after: i ? [i - 1] : [], milestone: false, checklist: [] }));
  }
  const out = arr.filter((x) => x && typeof x.title === 'string' && x.title.trim()).slice(0, 20).map((x, i) => ({
    title: x.title.trim().replace(/\.$/, '').slice(0, 90), days: Math.max(0, Math.min(60, Number(x.days) || (x.milestone ? 0 : 1))),
    after: (Array.isArray(x.after) ? x.after : []).map(Number).filter((j) => Number.isInteger(j) && j >= 0 && j < i), milestone: !!x.milestone,
    checklist: (Array.isArray(x.checklist) ? x.checklist : []).filter((c) => typeof c === 'string' && c.trim()).slice(0, 6).map((c) => c.trim().slice(0, 80)),
  }));
  return out.length >= 2 ? out : null;
}

/** A checklist for one task without AI: steps from the closest kind of goal, or a short generic list. */
export function checklistLocal(title) {
  const hit = KB.find(([rx]) => rx.test(title));
  if (hit) { const ck = hit[1].find((s) => s[2]?.ck)?.[2].ck; if (ck) return ck; return hit[1].filter((s) => !s[2]?.m).slice(0, 5).map((s) => s[0]); }
  return ['Work out what’s needed', 'Do the main part', 'Check the result', 'Tell whoever is waiting for it'];
}
export const checklistPrompt = (t, plan) => `Suggest a short checklist (3 to 6 steps) for this task in the plan "${plan.name}": "${t.title}".${t.notes ? `\nNotes: ${t.notes.slice(0, 400)}` : ''}\nReply with only a JSON array of short strings, each starting with a verb.`;
export function parseList(text) {
  const a = text.indexOf('['), b = text.lastIndexOf(']');
  if (a >= 0 && b > a) { try { const x = JSON.parse(text.slice(a, b + 1)); if (Array.isArray(x)) return x.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, 100)).slice(0, 8); } catch { /* fall through */ } }
  return text.split('\n').map((l) => l.trim()).filter((l) => /^([-*•]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '').trim()).slice(0, 8);
}

export function statusPrompt(plan, now = M.today(), ws = 1) {
  return `Write a short, friendly status update (under 160 words, Markdown, a title line then 2-4 short sections or bullets) for the plan "${plan.name}" from these facts. Mention what got done, what's next, and any risks (overdue or blocked work). Don't invent anything.

${M.reportMarkdown(plan, now, ws)}`;
}

/** A compact description of the plan for the AI assistant. */
export function contextOf(plan, now = M.today(), selected = []) {
  if (!plan) return 'Enterprise Plan is open on its start screen: no plan yet. create_plan starts one (from a template or blank).';
  const S = M.stats(plan, now); const who = (id) => M.personById(plan, id)?.name; const lab = (t) => t.labels.map((id) => M.labelById(plan, id)?.name).filter(Boolean);
  const list = M.sortTasks(plan.tasks, 'col', 1, plan).slice(0, 80).map((t) => {
    const bits = [t.id, `“${t.title}”`, M.colById(plan, t.col)?.name]; if (t.who) bits.push('@' + who(t.who)); if (t.priority) bits.push(M.PRIORITIES[t.priority].name);
    const sp = M.spanOf(t); if (sp) bits.push(sp[0] === sp[1] ? `due ${sp[1]}` : `${sp[0]} to ${sp[1]}`); if (t.time) bits.push(t.time); if (t.milestone) bits.push('milestone'); if (t.repeat) bits.push(M.repeatText(t.repeat).toLowerCase());
    if (lab(t).length) bits.push('#' + lab(t).join(' #')); if (t.deps.length) bits.push('waits for ' + t.deps.join(',')); if (t.checklist.length) bits.push(`checklist ${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`);
    return '- ' + bits.join(' · ');
  });
  return `Plan “${plan.name}” in Enterprise Plan (${plan.view} view). Today is ${M.longDate(now)} (${now}). ${S.done} of ${S.total} tasks done${S.overdue ? `, ${S.overdue} overdue` : ''}.
Columns (left to right): ${plan.cols.map((c) => `${c.name}${c.done ? ' (done)' : ''}`).join(', ')}. People: ${plan.people.map((p) => p.name).join(', ') || 'none'}. Labels: ${plan.labels.map((l) => l.name).join(', ') || 'none'}.
Selected: ${selected.join(', ') || 'nothing'}.
Tasks:${list.length ? '\n' + list.join('\n') : ' none yet'}${plan.tasks.length > 80 ? `\n(and ${plan.tasks.length - 80} more)` : ''}`;
}
