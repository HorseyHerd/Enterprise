// Enterprise Learn: the lesson player. Asks the questions one at a time, checks answers, explains mistakes and asks
// missed questions again at the end, then shows how it went. It imports nothing but the quiz engine and builds its own
// look, because the same code also runs inside exported web pages (copied in) and in a student's browser in a live class.
//
// createPlayer(host, {lesson, course, mode, ...}) → {el, destroy}. mode: 'practice' (feedback after each question),
// 'test' (feedback at the end), 'cards' (every question as a flashcard) or 'review' (spaced review, shuffled).
import { TYPES, check as checkLocal, parseBlanks, shuffle, shuffleNew, rng, expectedText, playable, tilesOf, blanksOf } from './quiz.js';

/* ============================== Little DOM helpers (no innerHTML for any text) ============================== */
function E(tag, cls, ...kids) { const n = document.createElement(tag); if (cls) n.className = cls; add(n, kids); return n; }
function add(n, ...kids) { for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; n.append(k instanceof Node ? k : document.createTextNode(String(k))); } return n; }
function B(cls, kids, onClick, title) { const b = E('button', cls, kids); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; }
const ICONS = {
  x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.5 4.5L19 7"/>', speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  slow: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 12h5"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.5-5.6 3.6-8.6.4 1.9 1.4 3 2.6 3.6C12 6.7 13.4 4.5 15.6 3c-.3 2.6.4 4.4 1.7 6.1 1.2 1.6 1.7 3.2 1.7 5.6C19 18.4 16 21 12 21z"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bulb: '<path d="M9 17.5h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2v.7h5.2v-.7c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>', play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>', turn: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20v-4.5h4.5"/>',
  sparkle: '<path d="M12 3.5 13.8 10 20.5 12 13.8 14 12 20.5 10.2 14 3.5 12 10.2 10z"/>', trophy: '<path d="M8 4.5h8v5a4 4 0 0 1-8 0z"/><path d="M8 6.5H5a3 3 0 0 0 3 4M16 6.5h3a3 3 0 0 1-3 4M12 13.5v3.5M8.5 20h7l-.8-3h-5.4z"/>',
  zap: '<path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6z"/>', target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
};
function svg(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ''; return s; // our own constant shapes, never user text
}
const pick = (list, rand) => list[Math.floor(rand() * list.length)];
const fmtClock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/* ============================== Sounds (made here, no files) ============================== */
let actx = null;
function tones(notes, { type = 'sine', gain = 0.05, step = 0.09, len = 0.16 } = {}) {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)(); const t0 = actx.currentTime + 0.02;
    notes.forEach((f, i) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.value = f; const t = t0 + i * step; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + len + 0.02); });
  } catch { /* no audio here */ }
}
const SOUNDS = { good: () => tones([587.3, 880], { type: 'triangle', gain: 0.06 }), bad: () => tones([246.9, 207.7], { type: 'sine', gain: 0.05, step: 0.12, len: 0.22 }), done: () => tones([523.3, 659.3, 784, 1046.5], { type: 'triangle', gain: 0.05, step: 0.1, len: 0.3 }) };

/* ============================== Speech (read aloud) with the browser's own voices ============================== */
export function browserSpeech() {
  const ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  let voices = ok ? speechSynthesis.getVoices() : [];
  if (ok) speechSynthesis.addEventListener?.('voiceschanged', () => { voices = speechSynthesis.getVoices(); });
  const voiceFor = (lang) => { const l = String(lang || 'en').toLowerCase(); const base = l.split('-')[0]; return voices.find((v) => v.lang.toLowerCase() === l) || voices.find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base) || null; };
  return {
    can: (lang) => ok && !!voiceFor(lang),
    say(text, lang, rate = 1) {
      if (!ok) return Promise.resolve(); speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(text).slice(0, 600)); const v = voiceFor(lang); if (v) u.voice = v; u.lang = v?.lang || lang || 'en'; u.rate = rate;
      return new Promise((r) => { u.onend = r; u.onerror = r; speechSynthesis.speak(u); });
    },
    stop: () => { if (ok) speechSynthesis.cancel(); },
  };
}

/* ============================== The player ============================== */
const DEFAULTS = { mode: 'practice', shuffle: false, shuffleChoices: true, retry: true, passMark: 70, timeLimit: 0, showAnswers: 'end', pick: 0 };
const PAIR_COLORS = ['#6366f1', '#0ea5e9', '#f59e0b', '#ec4899', '#10b981', '#8b5cf6', '#ef4444', '#14b8a6', '#a16207', '#64748b', '#0891b2', '#be185d'];
const PRAISE = ['Right!', 'Well done!', 'Exactly!', 'Spot on!', 'Nice work!', 'That’s it!'];
const OOPS = ['Not quite', 'Not this time', 'Close, but no'];

/**
 * opts: lesson {id, title, settings, questions}; course {title, lang, target, color}; mode; seed;
 * media(ref) → URL for a picture or sound; speech {can(lang), say(text, lang, rate)} (defaults to the browser's voices);
 * listen(lang) → {stop(), done: Promise<text>} to check speaking; explain({q, response, result}) → Promise<text> (AI);
 * remote {check(q, response) → Promise<result>} when questions come without answers (live class);
 * onAnswer({q, response, result, firstTry}); onFinish(summary) → Promise<extra?> ({xp, stars, streak, todayXP, goal, goalMet});
 * onExit(); next {label, run} for the end screen; sounds (true); labels {done}; closable (true); endScreen (true).
 */
export function createPlayer(host, opts = {}) {
  const o = { sounds: true, closable: true, ...opts };
  const speech = o.speech || browserSpeech();
  const root = E('div', 'lp'); root.tabIndex = -1; root.setAttribute('role', 'application'); root.setAttribute('aria-label', o.lesson?.title || 'Lesson');
  if (o.course?.color) root.style.setProperty('--lp-accent', o.course.color);
  host.append(root);
  let run = null; let timer = null; let destroyed = false;
  const onKey = (e) => run?.key(e);
  // Keys pressed while nothing has focus (a clicked button was removed, a click on empty space) still reach the lesson.
  const onDocKey = (e) => { if ((e.target === document.body || e.target === document.documentElement) && root.isConnected && root.getClientRects().length) run?.key(e); };
  root.addEventListener('keydown', onKey); document.addEventListener('keydown', onDocKey);

  function start(lesson, mode) { clearInterval(timer); run = makeRun(lesson, mode); run.show(); }
  start(o.lesson || { questions: [] }, o.mode);

  /* ------------------------------ One run through a lesson ------------------------------ */
  function makeRun(lesson, modeIn) {
    const st = { ...DEFAULTS, ...(lesson.settings || {}) };
    const mode = modeIn || (st.mode === 'test' ? 'test' : 'practice');
    const instant = mode !== 'test';
    const rand = rng(o.seed ?? ((Date.now() ^ 0x5bd1e995) >>> 0));
    const lang = o.course?.lang || 'en', target = o.course?.target || lang;
    let list = (lesson.questions || []).filter((q) => o.remote || playable(q));
    if (mode === 'test') list = list.filter((q) => q.type !== 'flashcard' && q.type !== 'speak');
    if (mode === 'cards') list = list.filter((q) => q.type !== 'open' && q.type !== 'hotspot');
    if (st.shuffle || mode === 'review' || mode === 'cards') list = shuffle(list, rand);
    if (st.pick > 0 && st.pick < list.length && mode !== 'review') { const keep = new Set(shuffle(list, rand).slice(0, st.pick)); list = list.filter((q) => keep.has(q)); }
    const queue = list.map((q) => ({ q, attempt: 1 }));
    const total = list.length; const results = new Map(); const keys = accentKeys(list);
    let pos = 0, combo = 0, bestCombo = 0, ui = null, phase = 'answer', busy = false, done = false; const started = Date.now();
    const deadline = mode === 'test' && st.timeLimit > 0 ? started + st.timeLimit * 60e3 : 0;

    const top = E('div', 'lp-top'); const stage = E('div', 'lp-stage'); const foot = E('div', 'lp-foot');
    const closeBtn = o.closable ? B('lp-icon', svg('x', 22), () => o.onExit?.(), 'Leave the lesson (Esc)') : null;
    const bar = E('div', 'lp-bar', E('div', 'lp-bar-fill')); bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(total));
    const count = E('span', 'lp-count'); const comboEl = E('span', 'lp-combo'); const clockEl = E('span', 'lp-clock');
    add(top, closeBtn, bar, comboEl, clockEl, count);
    root.replaceChildren(top, stage, foot); root.classList.remove('lp-ended');
    if (deadline) { timer = setInterval(() => { const left = deadline - Date.now(); clockEl.replaceChildren(svg('clock', 15), fmtClock(left)); clockEl.classList.toggle('lp-late', left < 60e3); if (left <= 0) { clearInterval(timer); finish(); } }, 500); clockEl.style.display = ''; } else clockEl.style.display = 'none';

    function progress() {
      const resolved = [...results.values()].filter((r) => r.final).length;
      bar.firstChild.style.width = (total ? (resolved / total) * 100 : 0) + '%'; bar.setAttribute('aria-valuenow', String(resolved));
      count.textContent = `${Math.min(total, resolved + (done ? 0 : 1))} / ${total}`;
      comboEl.replaceChildren(...(combo >= 3 ? [svg('flame', 15), `${combo} in a row`] : [])); comboEl.classList.toggle('lp-on', combo >= 3);
    }

    function show() {
      if (destroyed) return;
      if (!total) { stage.replaceChildren(E('div', 'lp-empty', E('b', null, 'This lesson has no questions to ask yet.'), E('span', null, 'Add some questions, then try again.'))); foot.replaceChildren(E('div', 'lp-foot-in', E('span', 'lp-grow'), B('lp-btn lp-primary', 'Close', () => o.onExit?.()))); progress(); return; }
      if (pos >= queue.length) return finish();
      const item = queue[pos]; const q = item.q; phase = 'answer';
      item.view ||= viewOf(q, st, rand, !!o.remote);
      const ctx = { q, view: item.view, update: refresh, media: (r) => media(r), speech, lang, target, keys, rand, mode, remote: !!o.remote, listen: o.listen, submit: (resp) => submit(resp) };
      ui = mode === 'cards' ? rCard(q, ctx, true) : (R[q.type] || rType)(q, ctx);
      const ask = mode === 'cards' ? 'Think of the answer, then turn the card over.' : TYPES[q.type]?.ask || '';
      const head = E('div', 'lp-ask', item.attempt > 1 ? E('span', 'lp-again', svg('turn', 14), 'Once more') : null, ask);
      const promptRow = ui.ownsPrompt ? null : promptView(q, ctx);
      const qEl = E('div', 'lp-q', head, promptRow, ui.el); qEl.setAttribute('aria-live', 'polite');
      stage.replaceChildren(qEl); stage.scrollTop = 0;
      footAnswer(q, item); progress();
      if (ui.focus) ui.focus(); else root.focus({ preventScroll: true });
      if (q.listen && !ui.ownsPrompt) setTimeout(() => sayIt(q, ctx), 350);
    }

    function footAnswer(q, item) {
      const hintBtn = q.hint && instant ? B('lp-btn lp-ghost', [svg('bulb', 17), 'Hint'], () => { hintBtn.replaceWith(E('div', 'lp-hint', svg('bulb', 16), q.hint)); }) : null;
      const skip = ui.selfButtons ? null : B('lp-btn lp-ghost', instant ? 'I don’t know' : 'Skip', () => submit(undefined, true));
      const checkBtn = ui.selfButtons ? null : B('lp-btn lp-primary lp-check', mode === 'test' ? (pos === queue.length - 1 ? 'Finish' : 'Next') : 'Check', () => submit());
      foot.className = 'lp-foot'; foot.replaceChildren(E('div', 'lp-foot-in', hintBtn, skip, E('span', 'lp-grow'), ...(ui.selfButtons || []), checkBtn));
      foot._check = checkBtn; refresh();
    }
    function refresh() { if (foot._check) foot._check.disabled = !ui?.ready(); }

    async function submit(given, skipped = false) {
      if (busy || phase !== 'answer' || done) return;
      const item = queue[pos]; const q = item.q;
      if (!skipped && given === undefined && !ui.ready()) return;
      const response = skipped ? undefined : given !== undefined ? given : ui.get();
      busy = true; foot.classList.add('lp-wait');
      let res;
      try {
        if (mode === 'cards' && !skipped) res = { correct: response === 'knew', score: response === 'knew' ? 1 : 0, note: null, expected: o.remote ? '' : expectedText(q) };
        else res = o.remote ? await o.remote.check(q, response) : checkLocal(q, response, { lang: target });
      }
      catch (e) { busy = false; foot.classList.remove('lp-wait'); toastIn(stage, 'Could not check the answer: ' + (e.message || e)); return; }
      busy = false; foot.classList.remove('lp-wait');
      if (skipped) res = { ...res, correct: q.type === 'open' ? null : false, score: q.type === 'open' ? null : 0, skipped: true, note: null };
      const prev = results.get(q.id);
      const rec = prev || { q, attempts: 0, first: null, firstResponse: undefined };
      rec.attempts++; rec.last = res; rec.response = response; if (!prev) { rec.first = res; rec.firstResponse = response; }
      const retry = instant && st.retry && mode !== 'cards' && item.attempt === 1 && res.correct === false && !o.remote;
      rec.final = !retry; results.set(q.id, rec);
      o.onAnswer?.({ q, response, result: res, firstTry: item.attempt === 1 });
      if (res.correct === true && item.attempt === 1) { combo++; bestCombo = Math.max(bestCombo, combo); } else if (res.correct === false) combo = 0;
      if (retry) queue.push({ q, attempt: 2 });
      if (!instant || q.type === 'flashcard' || mode === 'cards' || (q.type === 'speak' && response && typeof response === 'object')) { progress(); next(); return; }
      if (q.type === 'open' && res.pending && !skipped) { ui.lock?.(res); openFeedback(q, rec); progress(); return; }
      ui.lock?.(res); feedback(q, response, res); progress();
    }

    function feedback(q, response, res) {
      phase = 'feedback';
      const good = res.correct === true && !res.note, close = res.correct === true && !!res.note, bad = !res.correct;
      if (o.sounds) (res.correct ? SOUNDS.good : SOUNDS.bad)();
      const title = res.skipped ? 'Here is the answer' : good ? pick(PRAISE, rand) : close ? { typo: 'Right, but check the spelling', accents: 'Right! Mind the accents', close: 'Right, near enough', case: 'Almost: check the capitals' }[res.note] || 'Right!' : res.note === 'partly' ? 'Partly right' : res.note === 'case' ? 'Almost: check the capital letters' : pick(OOPS, rand);
      const lines = [];
      const shown = res.match && res.note ? res.match : res.expected;
      if ((bad || close) && shown) lines.push(E('div', 'lp-fb-ans', E('span', 'lp-fb-lbl', bad ? 'Right answer' : 'Written as'), E('span', 'lp-fb-val', shown)));
      if (q.listen && (q.say || q.prompt)) lines.push(E('div', 'lp-fb-said', E('span', 'lp-fb-lbl', 'You heard'), E('span', 'lp-fb-val', q.say || q.prompt)));
      if (q.explain) lines.push(E('div', 'lp-fb-why', q.explain));
      const whyBtn = bad && !q.explain && o.explain && !res.skipped ? B('lp-btn lp-ghost lp-small', [svg('sparkle', 15), 'Explain'], async () => {
        whyBtn.disabled = true; whyBtn.replaceChildren(svg('sparkle', 15), 'Thinking…');
        try { const t = await o.explain({ q, response, result: res }); whyBtn.replaceWith(E('div', 'lp-fb-why lp-ai', t || 'No explanation came back.')); }
        catch (e) { whyBtn.replaceWith(E('div', 'lp-fb-why', 'Could not explain right now: ' + (e.message || e))); }
      }) : null;
      const kind = good ? 'lp-good' : close ? 'lp-close' : 'lp-bad';
      const cont = B('lp-btn lp-primary lp-cont', 'Continue', () => next());
      foot.className = 'lp-foot ' + kind;
      foot.replaceChildren(E('div', 'lp-foot-in lp-fb', E('div', 'lp-fb-icon', svg(res.correct ? 'check' : 'x', 22)), E('div', 'lp-fb-body', E('div', 'lp-fb-title', title), lines, whyBtn), cont));
      foot._check = null; cont.focus({ preventScroll: true });
    }
    function openFeedback(q, rec) {
      phase = 'feedback';
      const sample = q.sample ? E('div', 'lp-fb-ans', E('span', 'lp-fb-lbl', 'A good answer'), E('span', 'lp-fb-val', q.sample)) : E('div', 'lp-fb-why', 'Your answer is saved for your teacher to read.');
      const judge = (v) => { rec.last = rec.first = { correct: v, score: v ? 1 : 0, expected: q.sample || '', self: true }; o.onAnswer?.({ q, response: { text: rec.response, self: v }, result: rec.last, firstTry: true }); if (v) { combo++; bestCombo = Math.max(bestCombo, combo); } else combo = 0; progress(); next(); };
      foot.className = 'lp-foot lp-close';
      foot.replaceChildren(E('div', 'lp-foot-in lp-fb', E('div', 'lp-fb-icon', svg('bulb', 22)), E('div', 'lp-fb-body', E('div', 'lp-fb-title', q.sample ? 'Compare with yours' : 'Saved'), sample),
        q.sample ? E('div', 'lp-fb-judge', B('lp-btn lp-ghost', 'Not quite', () => judge(false)), B('lp-btn lp-primary', 'Mine says that', () => judge(true))) : B('lp-btn lp-primary lp-cont', 'Continue', () => next())));
    }
    function next() { speech.stop?.(); if (done) return; pos++; show(); }

    async function finish() {
      if (done) return; done = true; clearInterval(timer); speech.stop?.(); root.classList.add('lp-ended');
      const answers = list.map((q) => { const r = results.get(q.id); return { qid: q.id, q, type: q.type, prompt: q.prompt || '', given: r ? describe(q, r.firstResponse, queue.find((x) => x.q === q)?.view) : '', expected: r?.first?.expected ?? (o.remote ? '' : expectedText(q)), correct: r ? r.first?.correct ?? null : false, score: r ? r.first?.score ?? null : 0, final: r ? r.last?.correct ?? null : false, firstTry: !!(r && r.first?.correct === true), attempts: r?.attempts || 0, answered: !!r, response: r?.firstResponse, note: r?.first?.note || null }; });
      const counted = answers.filter((a) => a.correct !== null && !(a.type === 'open'));
      const pts = (a) => (a.q.points ?? 1);
      const totalPts = counted.reduce((n, a) => n + pts(a), 0); const gotPts = counted.reduce((n, a) => n + pts(a) * (a.score || 0), 0);
      const right = counted.filter((a) => a.correct === true).length;
      const pct = totalPts ? Math.round((gotPts / totalPts) * 100) : 100;
      const summary = { lessonId: lesson.id, title: lesson.title || '', mode, total, right, counted: counted.length, percent: mode === 'test' ? pct : counted.length ? Math.round((right / counted.length) * 100) : 100, passMark: st.passMark, ms: Date.now() - started, bestCombo, answers, pending: answers.filter((a) => a.type === 'open' && a.answered && a.correct === null).length };
      summary.passed = summary.percent >= (st.passMark || 0);
      let extra = null; try { extra = await o.onFinish?.(summary); } catch (e) { console.warn(e); }
      if (destroyed || o.endScreen === false) return; // a live class shows its own screen between questions
      if (o.sounds) SOUNDS.done();
      endScreen(summary, extra || {});
    }

    function endScreen(S, X) {
      const perfect = S.counted >= 3 && S.right === S.counted;
      const heading = mode === 'test' ? (S.passMark ? (S.passed ? 'You passed!' : 'Not passed this time') : 'Test finished') : mode === 'cards' ? 'Cards done' : mode === 'review' ? 'Review done' : perfect ? 'Perfect lesson!' : 'Lesson complete';
      const sub = mode === 'test' ? `${S.percent}% · ${S.right} of ${S.counted} right${S.passMark ? ` · ${S.passMark}% needed to pass` : ''}` : `${S.right} of ${S.counted} right the first time`;
      const ring = ringSvg(S.percent / 100, S.percent + '%');
      const stats = E('div', 'lp-stats',
        X.xp != null ? stat('zap', `+${X.xp}`, 'XP') : null,
        X.streak ? stat('flame', String(X.streak), X.streak === 1 ? 'day streak' : 'days in a row') : null,
        X.stars ? E('div', 'lp-stat lp-stars', E('div', 'lp-stat-v', [1, 2, 3].map((n) => E('span', n <= X.stars ? 'lp-star on' : 'lp-star', svg('star', 22)))), E('div', 'lp-stat-l', 'stars')) : null,
        stat('clock', fmtClock(S.ms), 'time'), S.bestCombo >= 3 ? stat('flame', String(S.bestCombo), 'best run') : null);
      const goal = X.goal ? E('div', 'lp-goal' + (X.todayXP >= X.goal ? ' lp-met' : ''), E('div', 'lp-goal-bar', E('div', 'lp-goal-fill')), E('span', null, X.todayXP >= X.goal ? (X.goalMet ? 'Daily goal reached!' : 'Daily goal done') : `Daily goal: ${X.todayXP} of ${X.goal} XP`)) : null;
      if (goal) goal.querySelector('.lp-goal-fill').style.width = Math.min(100, (X.todayXP / X.goal) * 100) + '%';
      const showAns = mode !== 'test' || st.showAnswers !== 'never';
      const wrong = S.answers.filter((a) => a.answered && a.correct === false);
      const review = showAns && S.answers.length && mode !== 'cards' ? E('details', 'lp-review', E('summary', null, `See your answers${wrong.length ? ` (${wrong.length} to look at again)` : ''}`),
        E('ol', 'lp-rev-list', S.answers.map((a) => E('li', a.correct === true ? 'lp-rev-ok' : a.correct === false ? 'lp-rev-bad' : 'lp-rev-open',
          E('span', 'lp-rev-mark', svg(a.correct === true ? 'check' : a.correct === false ? 'x' : 'bulb', 15)),
          E('div', 'lp-rev-b', E('div', 'lp-rev-q', a.prompt || TYPES[a.type]?.label || ''), a.answered ? E('div', 'lp-rev-g', 'Your answer: ', a.given || '—') : E('div', 'lp-rev-g', 'Not answered'),
            a.correct !== true && a.expected ? E('div', 'lp-rev-e', a.type === 'open' ? 'A good answer: ' : 'Right answer: ', a.expected) : null))))) : null;
      const buttons = E('div', 'lp-end-btns',
        wrong.length && !o.remote && mode !== 'test' ? B('lp-btn lp-ghost', [svg('turn', 17), `Practise ${wrong.length === 1 ? 'the mistake' : `the ${wrong.length} mistakes`}`], () => start({ ...lesson, settings: { ...st, pick: 0, shuffle: true }, questions: wrong.map((a) => a.q) }, 'practice')) : null,
        !o.remote ? B('lp-btn lp-ghost', 'Try again', () => start(lesson, mode)) : null,
        o.next ? B('lp-btn lp-primary', o.next.label || 'Next lesson', () => o.next.run()) : null,
        o.closable ? B('lp-btn ' + (o.next ? 'lp-ghost' : 'lp-primary'), o.labels?.done || 'Done', () => o.onExit?.()) : null);
      const card = E('div', 'lp-end', E('div', 'lp-end-icon', svg(mode === 'test' ? (S.passed ? 'trophy' : 'target') : perfect ? 'trophy' : 'star', 34)), E('h2', 'lp-end-h', heading), E('div', 'lp-end-sub', sub), ring, stats, goal,
        S.pending ? E('div', 'lp-end-note', `${S.pending} written ${S.pending === 1 ? 'answer is' : 'answers are'} saved for your teacher.`) : null, review, buttons);
      stage.replaceChildren(card); foot.className = 'lp-foot lp-hide'; foot.replaceChildren(); top.replaceChildren(closeBtn || '', E('span', 'lp-grow'));
      if (perfect && mode !== 'test') confetti(root);
      requestAnimationFrame(() => buttons.querySelector('.lp-primary')?.focus({ preventScroll: true }));
    }

    function key(e) {
      if (e.defaultPrevented) return;
      const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key === 'Escape' && o.closable) { e.preventDefault(); e.stopPropagation(); o.onExit?.(); return; }
      if (done) return;
      if (phase === 'feedback') { if (e.key === 'Enter' && !e.target.closest('.lp-fb-judge')) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) next(); } return; }
      if (e.key === 'Enter' && !e.repeat) {
        if (e.target.tagName === 'TEXTAREA' && !(e.ctrlKey || e.metaKey)) return;
        const btn = e.target.closest?.('button');
        if (btn && btn.closest('.lp-foot') && !btn.classList.contains('lp-check')) return; // Hint, Skip…: the focused button acts itself
        if (btn && !ui?.enter && !ui?.ready()) return; // nothing chosen yet: Enter chooses the focused answer
        e.preventDefault(); e.stopPropagation(); if (ui?.enter) ui.enter(); else submit(); return;
      }
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && ui?.key?.(e.key)) { e.preventDefault(); e.stopPropagation(); }
    }
    return { show, key };
  }

  /* ------------------------------ The question's text, picture and sound ------------------------------ */
  function media(ref) { if (!ref) return ''; if (o.media) { try { return o.media(ref) || ref.src || ''; } catch { return ref.src || ''; } } return ref.src || ''; }
  function sayIt(q, ctx, rate = 1) {
    if (q.audio) { const a = new Audio(media(q.audio)); a.playbackRate = rate; a.play().catch(() => { }); return; }
    const t = q.say || q.prompt; if (t && speech.can(ctx.target)) speech.say(t, ctx.target, rate);
  }
  function promptView(q, ctx) {
    const listenable = q.audio || ((q.say || q.prompt) && speech.can(ctx.target));
    const listen = q.listen && listenable;
    const kids = [];
    if (listen) {
      kids.push(E('div', 'lp-listen', B('lp-play', svg('speaker', 30), () => sayIt(q, ctx), 'Play the sound (Space)'), B('lp-btn lp-ghost lp-small', [svg('slow', 16), 'Slower'], () => sayIt(q, ctx, 0.7))));
      if (q.say && q.prompt) kids.push(E('div', 'lp-prompt lp-prompt-sm', q.prompt)); // e.g. "Type what you hear"
    } else {
      const txt = q.prompt ? E('div', 'lp-prompt', q.prompt) : null;
      const canRead = q.prompt && (o.course?.readAloud || q.say) && speech.can(q.say ? ctx.target : ctx.lang);
      const read = canRead ? B('lp-icon lp-read', svg('speaker', 20), () => (q.say ? sayIt(q, ctx) : speech.say(q.prompt, ctx.lang)), 'Read it out loud') : null;
      if (txt || read) kids.push(E('div', 'lp-prompt-row', read, txt));
      if (q.audio && !q.listen) kids.push(E('div', 'lp-listen lp-listen-sm', B('lp-play lp-play-sm', svg('play', 18), () => sayIt(q, ctx), 'Play the sound')));
    }
    if (q.image && q.type !== 'hotspot') { const im = E('img', 'lp-img'); im.alt = ''; im.src = media(q.image); im.draggable = false; kids.push(im); }
    return E('div', 'lp-prompt-wrap', kids);
  }

  return {
    el: root,
    focus: () => root.focus({ preventScroll: true }),
    restart: (lesson, mode) => start(lesson || o.lesson, mode || o.mode),
    destroy() { destroyed = true; clearInterval(timer); speech.stop?.(); root.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onDocKey); root.remove(); },
  };
}

/* ============================== Display order (shuffles) for one showing of a question ============================== */
function viewOf(q, st, rand, remote) {
  const v = {}; const sh = st.shuffleChoices !== false;
  if (q.type === 'choice' || q.type === 'multi') { const list = (q.choices || []).filter((c) => (c.text || '').trim() || c.image); v.choices = sh ? shuffle(list, rand) : list; }
  if (q.type === 'match') { const ps = (q.pairs || []).filter((p) => ((p.left || '').trim() || p.image) && (remote || (p.right || '').trim())); v.lefts = sh ? shuffle(ps, rand) : ps; v.rights = shuffle(remote ? q.rights || [] : ps.map((p) => p.right), rand); }
  if (q.type === 'order') v.items = remote ? [...(q.items || [])] : shuffleNew((q.items || []).filter((x) => (x.text || '').trim()), rand);
  if (q.type === 'words') v.tiles = remote ? [...(q.tiles || [])] : shuffleNew([...tilesOf(q.answer), ...(q.extra || []).filter((w) => String(w).trim())], rand);
  if (q.type === 'sort') { v.groups = remote ? q.groups : (q.groups || []).filter((g) => (g.name || '').trim()).map((g) => ({ id: g.id, name: g.name })); v.items = shuffle(remote ? q.items || [] : (q.groups || []).flatMap((g) => (g.items || []).filter((x) => (x.text || '').trim())), rand); }
  if (q.type === 'blanks') { v.parts = remote ? q.parts : parseBlanks(q.text).map((p) => (p.answers ? { blank: true } : p)); v.bank = remote ? q.bank : q.bank ? shuffle([...blanksOf(q.text).map((b) => b.answers[0]), ...(q.extra || [])], rand) : null; }
  return v;
}
/** Letters with accents used by typed answers in the lesson (é, ñ, ü…), as buttons under the text box. */
function accentKeys(list) {
  const set = new Set();
  for (const q of list) {
    const texts = q.type === 'type' ? q.answers || [] : q.type === 'blanks' && !q.bank ? blanksOf(q.text || '').flatMap((b) => b.answers) : [];
    for (const t of texts) for (const ch of String(t)) if (/\p{L}/u.test(ch) && ch.charCodeAt(0) > 127) set.add(ch.toLowerCase());
  }
  return set.size && set.size <= 16 ? [...set].sort((a, b) => a.localeCompare(b)) : [];
}
/** What the learner answered, in words (for the answer review). */
function describe(q, resp, view) {
  if (resp === undefined || resp === null) return '';
  switch (q.type) {
    case 'choice': case 'multi': { const ids = new Set(Array.isArray(resp) ? resp : [resp]); return (q.choices || []).filter((c) => ids.has(c.id)).map((c) => c.text || '(picture)').join(', '); }
    case 'truefalse': return resp === true || resp === 'true' ? 'True' : 'False';
    case 'match': return (q.pairs || []).map((p) => `${p.left || '(picture)'} → ${resp[p.id] ?? '?'}`).join('; ');
    case 'order': { const by = new Map((q.items || view?.items || []).map((x) => [x.id, x.text])); return resp.map((id) => by.get(id)).join(' → '); }
    case 'words': return Array.isArray(resp) ? resp.join(' ') : String(resp);
    case 'blanks': return Array.isArray(resp) ? resp.map((x) => x || '…').join(' · ') : '';
    case 'sort': { const items = (view?.items || []); const groups = new Map((view?.groups || []).map((g) => [g.id, g.name])); return items.map((it) => `${it.text} → ${groups.get(resp[it.id]) || '?'}`).join('; '); }
    case 'hotspot': return 'A place on the picture';
    case 'flashcard': return resp === 'knew' ? 'Knew it' : 'Not yet';
    case 'open': return typeof resp === 'object' ? resp.text || '' : String(resp);
    case 'speak': return typeof resp === 'object' ? (resp.self ? 'Said it' : 'Skipped') : String(resp);
    default: return String(resp);
  }
}
function stat(ic, v, l) { return E('div', 'lp-stat', E('div', 'lp-stat-v', svg(ic, 20), v), E('div', 'lp-stat-l', l)); }
function ringSvg(frac, label) {
  const NS = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 120 120'); s.setAttribute('class', 'lp-ring');
  const c = (cls, r) => { const e = document.createElementNS(NS, 'circle'); e.setAttribute('cx', '60'); e.setAttribute('cy', '60'); e.setAttribute('r', String(r)); e.setAttribute('class', cls); return e; };
  const track = c('lp-ring-t', 50), fill = c('lp-ring-f', 50); const len = 2 * Math.PI * 50; fill.setAttribute('stroke-dasharray', `${len * Math.max(0, Math.min(1, frac))} ${len}`);
  const t = document.createElementNS(NS, 'text'); t.setAttribute('x', '60'); t.setAttribute('y', '67'); t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'lp-ring-l'); t.textContent = label;
  s.append(track, fill, t); return s;
}
function toastIn(where, text) { const t = E('div', 'lp-toast', text); where.append(t); setTimeout(() => t.remove(), 4000); }
function confetti(root) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const box = E('div', 'lp-confetti'); const cs = ['#6366f1', '#0ea5e9', '#f59e0b', '#ec4899', '#10b981', '#ef4444'];
  for (let i = 0; i < 36; i++) { const p = E('i'); p.style.left = Math.random() * 100 + '%'; p.style.background = cs[i % cs.length]; p.style.animationDelay = Math.random() * 0.5 + 's'; p.style.transform = `rotate(${Math.random() * 360}deg)`; box.append(p); }
  root.append(box); setTimeout(() => box.remove(), 3200);
}

/* ============================== The answer areas, one per question type ============================== */
// Each returns {el, ready(), get(), lock(result), key?(k), focus?(), enter?(), ownsPrompt?, selfButtons?}.
const R = {
  choice: rChoice, multi: rChoice, truefalse: rTrueFalse, match: rMatch, type: rType, blanks: rBlanks, order: rOrder,
  words: rWords, number: rNumber, sort: rSort, hotspot: rHotspot, flashcard: (q, c) => rCard(q, c, false), open: rOpen, speak: rSpeak,
};

function rChoice(q, c) {
  const many = q.type === 'multi' || q.many; const opts = c.view.choices; const sel = new Set(); const pics = opts.some((x) => x.image);
  const wrap = E('div', 'lp-choices' + (pics ? ' lp-pics' : '')); wrap.setAttribute('role', many ? 'group' : 'radiogroup');
  const btns = opts.map((ch, i) => {
    const im = ch.image ? E('img', 'lp-opt-img') : null; if (im) { im.src = c.media(ch.image); im.alt = ch.text || ''; im.draggable = false; }
    const b = B('lp-opt', [E('span', 'lp-key', String(i + 1)), im, ch.text ? E('span', 'lp-opt-t', ch.text) : null], () => toggle(i));
    b.setAttribute('role', many ? 'checkbox' : 'radio'); b.setAttribute('aria-checked', 'false'); return b;
  });
  add(wrap, btns);
  function toggle(i) {
    const id = opts[i]?.id; if (!id || wrap.classList.contains('lp-locked')) return;
    if (many) { sel.has(id) ? sel.delete(id) : sel.add(id); } else { sel.clear(); sel.add(id); }
    btns.forEach((b, k) => { const on = sel.has(opts[k].id); b.classList.toggle('lp-sel', on); b.setAttribute('aria-checked', String(on)); }); c.update();
  }
  return {
    el: wrap, ready: () => sel.size > 0, get: () => (many ? [...sel] : [...sel][0]),
    lock(r) { wrap.classList.add('lp-locked'); const right = new Set(r.reveal?.answer || []); btns.forEach((b, k) => { const id = opts[k].id; b.disabled = true; if (right.has(id)) b.classList.add('lp-right'); else if (sel.has(id)) b.classList.add('lp-wrong'); }); },
    key: (k) => { if (/^[1-9]$/.test(k) && +k <= opts.length) { toggle(+k - 1); return true; } return false; },
  };
}

function rTrueFalse(q, c) {
  let val = null; const wrap = E('div', 'lp-tf'); wrap.setAttribute('role', 'radiogroup');
  const mk = (v, label, ic, n) => { const b = B('lp-opt lp-tf-b', [E('span', 'lp-key', String(n)), svg(ic, 22), E('span', 'lp-opt-t', label)], () => set(v)); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false'); b.dataset.v = String(v); return b; };
  const yes = mk(true, 'True', 'check', 1), no = mk(false, 'False', 'x', 2); add(wrap, yes, no);
  function set(v) { if (wrap.classList.contains('lp-locked')) return; val = v; for (const b of [yes, no]) { const on = b.dataset.v === String(v); b.classList.toggle('lp-sel', on); b.setAttribute('aria-checked', String(on)); } c.update(); }
  return {
    el: wrap, ready: () => val !== null, get: () => val,
    lock(r) { wrap.classList.add('lp-locked'); for (const b of [yes, no]) { b.disabled = true; const v = b.dataset.v === 'true'; if (r.reveal && v === r.reveal.answer) b.classList.add('lp-right'); else if (v === val) b.classList.add('lp-wrong'); } },
    key: (k) => { const m = { 1: true, t: true, y: true, 2: false, f: false, n: false }[k.toLowerCase()]; if (m === undefined) return false; set(m); return true; },
  };
}

function rMatch(q, c) {
  const lefts = c.view.lefts, rights = c.view.rights; const pairOf = new Map(); // left id → right index
  let selL = null, selR = null; const wrap = E('div', 'lp-match');
  const colL = E('div', 'lp-mcol'), colR = E('div', 'lp-mcol');
  const lb = lefts.map((p) => { const im = p.image ? E('img', 'lp-m-img') : null; if (im) { im.src = c.media(p.image); im.alt = p.left || ''; im.draggable = false; } return B('lp-m', [E('span', 'lp-m-dot'), im, p.left ? E('span', 'lp-m-t', p.left) : null], () => clickL(p.id)); });
  const rb = rights.map((t, i) => B('lp-m', [E('span', 'lp-m-dot'), E('span', 'lp-m-t', t)], () => clickR(i)));
  add(colL, lb); add(colR, rb); add(wrap, colL, colR);
  const colorOf = new Map(); let colorN = 0;
  function paint() {
    const usedR = new Map([...pairOf].map(([l, r]) => [r, l]));
    lefts.forEach((p, i) => { const b = lb[i]; const r = pairOf.get(p.id); b.classList.toggle('lp-sel', selL === p.id); b.classList.toggle('lp-paired', r !== undefined); b.style.setProperty('--pc', r !== undefined ? colorOf.get(p.id) : ''); b.querySelector('.lp-m-dot').textContent = r !== undefined ? String([...pairOf.keys()].indexOf(p.id) + 1) : ''; });
    rights.forEach((t, i) => { const b = rb[i]; const l = usedR.get(i); b.classList.toggle('lp-sel', selR === i); b.classList.toggle('lp-paired', l !== undefined); b.style.setProperty('--pc', l !== undefined ? colorOf.get(l) : ''); b.querySelector('.lp-m-dot').textContent = l !== undefined ? String([...pairOf.keys()].indexOf(l) + 1) : ''; });
    c.update();
  }
  function link(l, r) { for (const [k, v] of pairOf) if (v === r) pairOf.delete(k); pairOf.set(l, r); if (!colorOf.has(l)) colorOf.set(l, PAIR_COLORS[colorN++ % PAIR_COLORS.length]); selL = null; selR = null; }
  function clickL(id) { if (wrap.classList.contains('lp-locked')) return; if (pairOf.has(id) && selR === null) { pairOf.delete(id); selL = id; } else if (selR !== null) link(id, selR); else selL = selL === id ? null : id; paint(); }
  function clickR(i) { if (wrap.classList.contains('lp-locked')) return; const owner = [...pairOf].find(([, v]) => v === i)?.[0]; if (owner && selL === null) { pairOf.delete(owner); selR = i; } else if (selL !== null) link(selL, i); else selR = selR === i ? null : i; paint(); }
  paint();
  return {
    el: wrap, ready: () => lefts.length > 0 && lefts.every((p) => pairOf.has(p.id)),
    get: () => Object.fromEntries(lefts.map((p) => [p.id, rights[pairOf.get(p.id)]])),
    lock(r) {
      wrap.classList.add('lp-locked'); const ok = new Map((r.parts || []).map((x) => [x.id, x.ok]));
      lefts.forEach((p, i) => { const good = ok.get(p.id); lb[i].disabled = true; lb[i].classList.add(good ? 'lp-right' : 'lp-wrong'); const ri = pairOf.get(p.id); if (ri !== undefined) rb[ri].classList.add(good ? 'lp-right' : 'lp-wrong'); if (!good && r.reveal?.pairs?.[p.id]) lb[i].append(E('span', 'lp-m-fix', '→ ' + r.reveal.pairs[p.id])); });
      rb.forEach((b) => { b.disabled = true; });
    },
  };
}

function textBox(c, { inputmode, placeholder = 'Type here', lang } = {}) {
  const inp = E('input', 'lp-input'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('autocapitalize', 'off'); inp.placeholder = placeholder; if (inputmode) inp.inputMode = inputmode; if (lang) inp.lang = lang;
  inp.addEventListener('input', () => c.update());
  return inp;
}
function keysRow(c, getInput) {
  if (!c.keys.length) return null;
  return E('div', 'lp-keys', c.keys.map((ch) => { const b = B('lp-k', ch, () => { const inp = getInput(); if (!inp || inp.readOnly) return; const s0 = inp.selectionStart ?? inp.value.length, s1 = inp.selectionEnd ?? s0; inp.value = inp.value.slice(0, s0) + ch + inp.value.slice(s1); inp.selectionStart = inp.selectionEnd = s0 + ch.length; inp.focus(); c.update(); }); b.tabIndex = -1; b.addEventListener('mousedown', (e) => e.preventDefault()); return b; }));
}
function rType(q, c) {
  const inp = textBox(c, { lang: c.target }); const wrap = E('div', 'lp-typed', inp, keysRow(c, () => inp));
  return {
    el: wrap, ready: () => inp.value.trim() !== '', get: () => inp.value, focus: () => inp.focus(),
    lock(r) { inp.readOnly = true; wrap.classList.add(r.correct ? (r.note ? 'lp-close' : 'lp-right') : 'lp-wrong'); },
  };
}
function rNumber(q, c) {
  const inp = textBox(c, { inputmode: 'decimal', placeholder: 'Number' }); inp.classList.add('lp-num');
  const wrap = E('div', 'lp-typed lp-numrow', inp, q.unit ? E('span', 'lp-unit', q.unit) : null);
  return { el: wrap, ready: () => inp.value.trim() !== '', get: () => inp.value, focus: () => inp.focus(), lock(r) { inp.readOnly = true; wrap.classList.add(r.correct ? 'lp-right' : 'lp-wrong'); } };
}

function rBlanks(q, c) {
  const parts = c.view.parts || []; const bank = c.view.bank; const n = parts.filter((p) => p.blank).length;
  const vals = new Array(n).fill(''); let focusI = 0; const slots = []; const sentence = E('div', 'lp-sentence');
  let bi = 0;
  for (const p of parts) {
    if (!p.blank) { add(sentence, p.text); continue; }
    const i = bi++;
    if (bank) { const s = B('lp-slot', '\u00a0', () => { if (wrap.classList.contains('lp-locked')) return; if (vals[i]) { returnChip(vals[i]); vals[i] = ''; s.textContent = '\u00a0'; s.classList.remove('lp-filled'); c.update(); } focusI = i; mark(); }); slots.push(s); sentence.append(s); }
    else { const inp = E('input', 'lp-blank'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.lang = c.target; inp.setAttribute('aria-label', `Blank ${i + 1}`); inp.addEventListener('input', () => { vals[i] = inp.value; fit(inp); c.update(); }); inp.addEventListener('focus', () => { focusI = i; }); fit(inp); slots.push(inp); sentence.append(inp); }
  }
  function fit(inp) { inp.style.width = Math.max(5, Math.min(24, (inp.value || '').length + 2)) + 'ch'; }
  const chips = bank ? bank.map((w) => B('lp-tile', w, () => useChip(w, chipBtn(w)))) : [];
  const chipBtn = (w) => chips.find((b) => b.textContent === w && !b.classList.contains('lp-used'));
  function useChip(w, b) {
    if (!b || wrap.classList.contains('lp-locked')) return; let i = vals[focusI] ? vals.findIndex((v) => !v) : focusI; if (i < 0) return;
    vals[i] = w; slots[i].textContent = w; slots[i].classList.add('lp-filled'); b.classList.add('lp-used'); b.disabled = true;
    focusI = vals.findIndex((v) => !v); if (focusI < 0) focusI = i; mark(); c.update();
  }
  function returnChip(w) { const b = chips.find((x) => x.textContent === w && x.classList.contains('lp-used')); if (b) { b.classList.remove('lp-used'); b.disabled = false; } }
  function mark() { if (bank) slots.forEach((s, k) => s.classList.toggle('lp-focus', k === focusI)); }
  mark();
  const wrap = E('div', 'lp-blanks', sentence, bank ? E('div', 'lp-bank', chips) : keysRow(c, () => slots[focusI]));
  return {
    el: wrap, ready: () => n > 0 && vals.every((v) => String(v).trim()), get: () => [...vals],
    focus: () => { if (!bank) slots[0]?.focus(); },
    lock(r) {
      wrap.classList.add('lp-locked'); slots.forEach((s, k) => { const ok = r.parts?.[k]?.ok; s.classList.add(ok ? 'lp-right' : 'lp-wrong'); if (s.tagName === 'INPUT') s.readOnly = true; else s.disabled = true; if (!ok && r.reveal?.answers?.[k]) s.after(E('span', 'lp-fix', r.reveal.answers[k])); });
      chips.forEach((b) => { b.disabled = true; });
    },
  };
}

function rOrder(q, c) {
  const items = [...c.view.items]; const list = E('div', 'lp-order');
  const rows = new Map(items.map((it) => [it.id, row(it)]));
  function row(it) {
    const r = E('div', 'lp-row', E('span', 'lp-grip', svg('grip', 18)), E('span', 'lp-row-n'), E('span', 'lp-row-t', it.text),
      B('lp-icon lp-mv', svg('up', 18), () => move(it.id, -1), 'Move up'), B('lp-icon lp-mv', svg('down', 18), () => move(it.id, 1), 'Move down'));
    r.dataset.id = it.id; r.tabIndex = 0;
    r.addEventListener('keydown', (e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); move(it.id, e.key === 'ArrowUp' ? -1 : 1); r.focus(); } });
    r.querySelector('.lp-grip').addEventListener('pointerdown', (e) => drag(e, r));
    return r;
  }
  function paint() { list.replaceChildren(...items.map((it, i) => { const r = rows.get(it.id); r.querySelector('.lp-row-n').textContent = String(i + 1); return r; })); }
  function move(id, d) { if (list.classList.contains('lp-locked')) return; const i = items.findIndex((x) => x.id === id); const j = i + d; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; paint(); c.update(); }
  function drag(e, r) {
    if (list.classList.contains('lp-locked')) return; e.preventDefault(); r.setPointerCapture?.(e.pointerId); r.classList.add('lp-dragging');
    const mv = (ev) => {
      const id = r.dataset.id; const i = items.findIndex((x) => x.id === id);
      const others = [...list.children].filter((x) => x !== r);
      let j = 0; for (const x of others) { const b = x.getBoundingClientRect(); if (ev.clientY > b.top + b.height / 2) j++; }
      if (j !== i) { const [it] = items.splice(i, 1); items.splice(j, 0, it); paint(); }
    };
    const up = () => { r.classList.remove('lp-dragging'); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); c.update(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }
  paint();
  return {
    el: list, ready: () => items.length > 1, get: () => items.map((x) => x.id),
    lock(r) { list.classList.add('lp-locked'); (r.parts || []).forEach((p) => rows.get(p.id)?.classList.add(p.ok ? 'lp-right' : 'lp-wrong')); list.querySelectorAll('button').forEach((b) => { b.disabled = true; }); },
  };
}

function rWords(q, c) {
  const tiles = c.view.tiles.map((t, i) => ({ t, i })); const line = []; const wrap = E('div', 'lp-words');
  const lineEl = E('div', 'lp-line'); const bankEl = E('div', 'lp-bank');
  const btn = new Map(tiles.map((x) => [x.i, B('lp-tile', x.t, () => toggle(x.i))]));
  function toggle(i) { if (wrap.classList.contains('lp-locked')) return; const k = line.indexOf(i); if (k >= 0) line.splice(k, 1); else line.push(i); paint(); c.update(); }
  function paint() {
    lineEl.replaceChildren(...line.map((i) => btn.get(i)));
    bankEl.replaceChildren(...tiles.map((x) => (line.includes(x.i) ? E('span', 'lp-tile lp-ghost-tile', x.t) : btn.get(x.i))));
    lineEl.classList.toggle('lp-empty-line', !line.length);
  }
  paint(); add(wrap, lineEl, bankEl);
  return {
    el: wrap, ready: () => line.length > 0, get: () => line.map((i) => tiles.find((x) => x.i === i).t),
    lock(r) { wrap.classList.add('lp-locked'); lineEl.classList.add(r.correct ? 'lp-right' : 'lp-wrong'); btn.forEach((b) => { b.disabled = true; }); },
    key: (k) => { if (k === 'Backspace' && line.length) { line.pop(); paint(); c.update(); return true; } return false; },
  };
}

function rSort(q, c) {
  const groups = c.view.groups, items = c.view.items; const place = new Map(); let sel = null;
  const wrap = E('div', 'lp-sort'); const tray = E('div', 'lp-tray'); const boxes = new Map();
  const chips = new Map(items.map((it) => [it.id, B('lp-tile lp-chip', it.text, (e) => {
    e.stopPropagation(); if (wrap.classList.contains('lp-locked')) return;
    if (sel && sel !== it.id && place.has(it.id)) return drop(place.get(it.id)); // a card is chosen: clicking anywhere in a group puts it there
    sel = sel === it.id ? null : it.id; paint();
  })]));
  for (const ch of chips.values()) ch.addEventListener('pointerdown', (e) => dragChip(e, ch));
  const grid = E('div', 'lp-groups' + (groups.length > 3 ? ' lp-g4' : ''));
  for (const g of groups) { const body = E('div', 'lp-gbody'); const box = E('div', 'lp-group', E('div', 'lp-gname', g.name), body); box.addEventListener('click', () => drop(g.id)); box.dataset.g = g.id; boxes.set(g.id, { box, body }); grid.append(box); }
  tray.addEventListener('click', () => drop(null));
  function drop(gid) { if (!sel || wrap.classList.contains('lp-locked')) return; if (gid) place.set(sel, gid); else place.delete(sel); sel = null; paint(); c.update(); }
  function paint() {
    tray.replaceChildren(...items.filter((it) => !place.has(it.id)).map((it) => chips.get(it.id)));
    if (!tray.children.length) tray.append(E('span', 'lp-tray-done', 'All sorted. Click Check, or move any card again.'));
    for (const [gid, { body, box }] of boxes) { body.replaceChildren(...items.filter((it) => place.get(it.id) === gid).map((it) => chips.get(it.id))); box.classList.toggle('lp-target', !!sel); }
    for (const [id, ch] of chips) ch.classList.toggle('lp-sel', sel === id);
  }
  function dragChip(e, ch) {
    if (wrap.classList.contains('lp-locked') || e.button > 0) return;
    const id = [...chips].find(([, b]) => b === ch)[0]; const x0 = e.clientX, y0 = e.clientY; let ghost = null;
    const mv = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!ghost) { ghost = ch.cloneNode(true); ghost.classList.add('lp-drag-ghost'); document.body.append(ghost); sel = id; paint(); }
      ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
    };
    const up = (ev) => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      if (!ghost) return; ghost.remove(); const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const g = under?.closest?.('.lp-group'); if (g && wrap.contains(g)) drop(g.dataset.g); else if (under?.closest?.('.lp-tray')) drop(null); else { sel = null; paint(); }
      ch.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }
  paint(); add(wrap, tray, grid);
  return {
    el: wrap, ready: () => items.length > 0 && items.every((it) => place.has(it.id)), get: () => Object.fromEntries(place),
    lock(r) {
      wrap.classList.add('lp-locked'); const ok = new Map((r.parts || []).map((p) => [p.id, p.ok])); const names = new Map(groups.map((g) => [g.id, g.name]));
      for (const [id, ch] of chips) { ch.disabled = true; const good = ok.get(id); ch.classList.add(good ? 'lp-right' : 'lp-wrong'); if (!good && r.reveal?.groups?.[id]) ch.append(E('span', 'lp-chip-fix', '→ ' + (names.get(r.reveal.groups[id]) || ''))); }
    },
  };
}

function rHotspot(q, c) {
  let pt = null; const box = E('div', 'lp-hot'); const img = E('img', 'lp-hot-img'); img.src = c.media(q.image); img.alt = ''; img.draggable = false;
  const marker = E('span', 'lp-marker'); marker.style.display = 'none'; add(box, img, marker);
  box.addEventListener('click', (e) => { if (box.classList.contains('lp-locked')) return; const b = img.getBoundingClientRect(); pt = { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }; if (pt.x < 0 || pt.y < 0 || pt.x > 1 || pt.y > 1) { pt = null; return; } marker.style.display = ''; marker.style.left = pt.x * 100 + '%'; marker.style.top = pt.y * 100 + '%'; c.update(); });
  return {
    el: E('div', 'lp-hotwrap', box), ready: () => !!pt, get: () => pt,
    lock(r) { box.classList.add('lp-locked'); marker.classList.add(r.correct ? 'lp-right' : 'lp-wrong'); for (const t of r.reveal?.targets || []) { const z = E('span', 'lp-zone'); Object.assign(z.style, { left: t.x * 100 + '%', top: t.y * 100 + '%', width: t.w * 100 + '%', height: t.h * 100 + '%' }); box.append(z); } },
  };
}

/** A flashcard. asCard: any question shown as a card (Flashcards mode): the front is the question, the back its answer. */
function rCard(q, c, asCard) {
  let flipped = false;
  const frontText = q.type === 'blanks' ? parseBlanks(q.text).map((p) => (p.answers ? '_____' : p.text)).join('') : q.prompt || '';
  const backText = asCard ? expectedText(q) : q.back || '';
  const faceImg = (ref) => { if (!ref) return null; const im = E('img', 'lp-card-img'); im.src = c.media(ref); im.alt = ''; im.draggable = false; return im; };
  const front = E('div', 'lp-face lp-front', faceImg(q.image), E('div', 'lp-card-t', frontText), q.type === 'blanks' && q.prompt ? E('div', 'lp-card-sub', q.prompt) : null, E('div', 'lp-card-tip', 'Click or press Space to turn over'));
  const back = E('div', 'lp-face lp-back', frontText ? E('div', 'lp-card-ref', frontText) : null, faceImg(asCard ? null : q.backImage), E('div', 'lp-card-t', backText), asCard && q.explain ? E('div', 'lp-card-sub', q.explain) : null);
  const card = E('div', 'lp-card', E('div', 'lp-card-in', front, back)); card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', 'Flashcard. Press Space to turn it over.');
  const sayBtn = q.say && c.speech.can(c.target) ? B('lp-icon lp-read lp-card-say', svg('speaker', 20), (e) => { e.stopPropagation(); c.speech.say(q.say, c.target); }, 'Read it out loud') : null;
  if (sayBtn) card.append(sayBtn);
  const again = B('lp-btn lp-ghost', [E('span', 'lp-key', '1'), 'Not yet'], () => c.submit('again'));
  const knew = B('lp-btn lp-primary', [E('span', 'lp-key', '2'), 'I knew it'], () => c.submit('knew'));
  const turn = B('lp-btn lp-primary', [svg('turn', 17), 'Turn over'], () => flip());
  const self = [turn];
  function flip() { flipped = !flipped; card.classList.toggle('lp-flipped', flipped); if (flipped) { turn.replaceWith(again); again.after(knew); knew.focus({ preventScroll: true }); } }
  card.addEventListener('click', () => { if (!flipped) flip(); });
  return {
    el: E('div', 'lp-cardwrap', card), ownsPrompt: true, selfButtons: self, ready: () => flipped, get: () => 'knew',
    enter: () => { if (!flipped) flip(); else c.submit('knew'); },
    key: (k) => { if (k === ' ' || k === 'Spacebar') { if (!flipped) flip(); return true; } if (flipped && k === '1') { c.submit('again'); return true; } if (flipped && k === '2') { c.submit('knew'); return true; } return false; },
    focus: () => card.focus({ preventScroll: true }),
  };
}

function rOpen(q, c) {
  const ta = E('textarea', 'lp-area'); ta.placeholder = 'Write your answer here'; ta.rows = 5; ta.spellcheck = true;
  const cnt = E('div', 'lp-wc'); const upd = () => { const n = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0; cnt.textContent = `${n} ${n === 1 ? 'word' : 'words'}${q.words ? ` · aim for ${q.words}` : ''} · Ctrl+Enter to check`; c.update(); };
  ta.addEventListener('input', upd); upd();
  return { el: E('div', 'lp-open', ta, cnt), ready: () => ta.value.trim() !== '', get: () => ta.value, focus: () => ta.focus(), lock() { ta.readOnly = true; } };
}

function rSpeak(q, c) {
  const text = q.answer || ''; const wrap = E('div', 'lp-speak');
  const hear = c.speech.can(c.target) ? B('lp-btn lp-ghost', [svg('speaker', 18), 'Hear it'], () => c.speech.say(text, c.target, 0.9)) : null;
  add(wrap, E('div', 'lp-say', text), hear ? E('div', 'lp-say-row', hear) : null);
  let heard = '';
  if (c.listen && !c.remote) {
    const status = E('div', 'lp-said'); let rec = null;
    const mic = B('lp-mic', svg('mic', 30), async () => {
      if (rec) { rec.stop(); return; }
      try { rec = c.listen(c.target); mic.classList.add('lp-on'); status.textContent = 'Listening… click again when you are done.'; heard = String(await rec.done || ''); }
      catch (e) { status.textContent = 'Could not listen: ' + (e.message || e); }
      rec = null; mic.classList.remove('lp-on');
      if (heard.trim()) { status.textContent = `Heard: “${heard.trim()}”`; c.submit(heard); } else if (!status.textContent.startsWith('Could')) status.textContent = 'Nothing was heard. Try again, closer to the microphone.';
    }, 'Speak (click, say it, click again)');
    add(wrap, E('div', 'lp-mic-row', mic), status);
    return { el: wrap, ownsPrompt: false, ready: () => false, get: () => heard, selfButtons: [B('lp-btn lp-ghost', 'Skip', () => c.submit({ self: false }))] };
  }
  return { el: wrap, ready: () => false, get: () => ({ self: true }), selfButtons: [B('lp-btn lp-ghost', 'Skip', () => c.submit({ self: false })), B('lp-btn lp-primary', 'I said it', () => c.submit({ self: true }))] };
}

/* ============================== The look (lp- names only; follows the app theme, or its own light/dark on the web) ============================== */
export const PLAYER_CSS = `
.lp { --lp-accent: #6366f1; --lp-bg: var(--bg-1, #f4f5f8); --lp-card: var(--bg-2, #fff); --lp-card-2: var(--bg-3, #f1f3f6); --lp-card-3: var(--bg-4, #e6e9ee); --lp-text: var(--text, #15171b); --lp-dim: var(--text-2, #4a515e); --lp-faint: var(--text-3, #7d8592); --lp-line: var(--line, #e0e3e9); --lp-line-2: var(--line-2, #cfd4dc);
  --lp-good: #16a34a; --lp-bad: #dc2626; --lp-close: #d97706; --lp-font: var(--font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
  position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--lp-bg); color: var(--lp-text); font: 15px/1.45 var(--lp-font); outline: none; user-select: none; overflow: hidden; }
.lp *, .lp *::before, .lp *::after { box-sizing: border-box; }
.lp button { font: inherit; color: inherit; }
.lp-top { display: flex; align-items: center; gap: 14px; padding: 12px 20px; flex: none; max-width: 860px; width: 100%; margin: 0 auto; }
.lp-icon { display: inline-grid; place-items: center; width: 38px; height: 38px; border-radius: 10px; border: 0; background: transparent; color: var(--lp-faint); cursor: pointer; flex: none; }
.lp-icon:hover { background: var(--lp-card-2); color: var(--lp-text); }
.lp-bar { flex: 1; height: 12px; border-radius: 99px; background: var(--lp-card-3); overflow: hidden; }
.lp-bar-fill { height: 100%; width: 0; border-radius: 99px; background: linear-gradient(90deg, var(--lp-accent), color-mix(in srgb, var(--lp-accent) 70%, #fff)); transition: width .45s cubic-bezier(.3,.8,.3,1); }
.lp-count { font-variant-numeric: tabular-nums; color: var(--lp-dim); font-weight: 600; min-width: 52px; text-align: right; }
.lp-combo { display: none; align-items: center; gap: 4px; color: #ea580c; font-weight: 700; font-size: 13px; }
.lp-combo.lp-on { display: inline-flex; animation: lp-pop .35s ease; }
.lp-clock { display: inline-flex; align-items: center; gap: 5px; font-variant-numeric: tabular-nums; color: var(--lp-dim); font-weight: 600; padding: 4px 10px; border-radius: 99px; background: var(--lp-card-2); }
.lp-clock.lp-late { color: var(--lp-bad); }
.lp-stage { flex: 1; overflow: auto; display: flex; flex-direction: column; padding: 8px 24px 24px; }
.lp-q { width: 100%; max-width: 720px; margin: auto; padding: 12px 0 28px; display: flex; flex-direction: column; gap: 18px; animation: lp-in .28s ease; }
.lp-ask { display: flex; align-items: center; gap: 10px; color: var(--lp-accent); font-weight: 700; font-size: 13.5px; letter-spacing: .01em; }
.lp-again { display: inline-flex; align-items: center; gap: 5px; color: var(--lp-close); background: color-mix(in srgb, var(--lp-close) 12%, transparent); padding: 3px 9px; border-radius: 99px; font-size: 12px; }
.lp-prompt-wrap { display: flex; flex-direction: column; gap: 14px; }
.lp-prompt-row { display: flex; align-items: flex-start; gap: 10px; }
.lp-prompt { font-size: 23px; line-height: 1.35; font-weight: 650; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.lp-prompt-sm { font-size: 16px; font-weight: 500; color: var(--lp-dim); }
.lp-read { color: var(--lp-accent); background: color-mix(in srgb, var(--lp-accent) 10%, transparent); margin-top: -2px; }
.lp-img { max-width: 100%; max-height: 260px; object-fit: contain; align-self: flex-start; border-radius: 12px; border: 1px solid var(--lp-line); background: var(--lp-card); }
.lp-listen { display: flex; align-items: center; gap: 14px; }
.lp-play { width: 76px; height: 76px; border-radius: 22px; border: 0; background: var(--lp-accent); color: #fff; display: grid; place-items: center; cursor: pointer; box-shadow: 0 6px 18px color-mix(in srgb, var(--lp-accent) 35%, transparent); transition: transform .12s; }
.lp-play:hover { transform: translateY(-1px); } .lp-play:active { transform: scale(.97); }
.lp-play-sm { width: 44px; height: 44px; border-radius: 12px; box-shadow: none; }
.lp-choices { display: grid; gap: 10px; }
.lp-choices.lp-pics { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
.lp-opt { display: flex; align-items: center; gap: 12px; width: 100%; padding: 13px 16px; border-radius: 14px; border: 1.5px solid var(--lp-line-2); background: var(--lp-card); text-align: left; cursor: pointer; font-size: 16.5px; transition: border-color .12s, background .12s, transform .08s; box-shadow: 0 1px 2px rgba(0,0,0,.04); }
.lp-opt:hover:not(:disabled) { border-color: color-mix(in srgb, var(--lp-accent) 55%, var(--lp-line-2)); }
.lp-opt:active:not(:disabled) { transform: scale(.99); }
.lp-pics .lp-opt { flex-direction: column; align-items: stretch; text-align: center; padding: 10px; position: relative; }
.lp-pics .lp-key { position: absolute; top: 8px; left: 8px; }
.lp-opt-img { width: 100%; aspect-ratio: 4/3; object-fit: contain; border-radius: 8px; background: var(--lp-card-2); }
.lp-opt-t { flex: 1; overflow-wrap: anywhere; }
.lp-key { display: inline-grid; place-items: center; min-width: 26px; height: 26px; padding: 0 6px; border-radius: 8px; border: 1px solid var(--lp-line-2); color: var(--lp-faint); font-size: 12.5px; font-weight: 700; flex: none; background: var(--lp-card); }
.lp-sel { border-color: var(--lp-accent) !important; background: color-mix(in srgb, var(--lp-accent) 9%, var(--lp-card)) !important; }
.lp-sel .lp-key { background: var(--lp-accent); border-color: var(--lp-accent); color: #fff; }
.lp-right { border-color: var(--lp-good) !important; background: color-mix(in srgb, var(--lp-good) 11%, var(--lp-card)) !important; }
.lp-right .lp-key { background: var(--lp-good); border-color: var(--lp-good); color: #fff; }
.lp-wrong { border-color: var(--lp-bad) !important; background: color-mix(in srgb, var(--lp-bad) 9%, var(--lp-card)) !important; }
.lp-wrong .lp-key { background: var(--lp-bad); border-color: var(--lp-bad); color: #fff; }
.lp-locked .lp-opt:disabled, .lp-locked button:disabled { cursor: default; opacity: 1; }
.lp-locked .lp-opt:not(.lp-right):not(.lp-wrong) { opacity: .55; }
.lp-tf { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.lp-tf-b { justify-content: center; padding: 22px 16px; font-size: 19px; font-weight: 650; }
.lp-tf-b svg { color: var(--lp-faint); }
.lp-match { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.lp-mcol { display: flex; flex-direction: column; gap: 10px; }
.lp-m { position: relative; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 10px 14px; border-radius: 12px; border: 1.5px solid var(--lp-line-2); background: var(--lp-card); cursor: pointer; text-align: left; font-size: 16px; transition: border-color .12s, background .12s; }
.lp-m:hover:not(:disabled) { border-color: color-mix(in srgb, var(--lp-accent) 55%, var(--lp-line-2)); }
.lp-m-dot { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; border: 1.5px dashed var(--lp-line-2); font-size: 11.5px; font-weight: 700; color: #fff; flex: none; }
.lp-m.lp-paired { border-color: var(--pc); background: color-mix(in srgb, var(--pc) 9%, var(--lp-card)); }
.lp-m.lp-paired .lp-m-dot { background: var(--pc); border: 0; }
.lp-m.lp-sel { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lp-accent) 25%, transparent); }
.lp-m-img { width: 54px; height: 40px; object-fit: contain; border-radius: 6px; }
.lp-m-t { flex: 1; overflow-wrap: anywhere; }
.lp-m-fix { font-size: 13px; color: var(--lp-good); font-weight: 600; margin-left: auto; }
.lp-typed { display: flex; flex-direction: column; gap: 10px; }
.lp-input, .lp-area { width: 100%; font: 18px/1.4 var(--lp-font); color: var(--lp-text); background: var(--lp-card); border: 1.5px solid var(--lp-line-2); border-radius: 14px; padding: 14px 16px; outline: none; user-select: text; transition: border-color .12s, box-shadow .12s; }
.lp-input:focus, .lp-area:focus { border-color: var(--lp-accent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--lp-accent) 16%, transparent); }
.lp-area { min-height: 150px; resize: vertical; font-size: 16px; }
.lp-numrow { flex-direction: row; align-items: center; }
.lp-num { max-width: 240px; font-variant-numeric: tabular-nums; }
.lp-unit { font-size: 18px; color: var(--lp-dim); font-weight: 600; }
.lp-typed.lp-right .lp-input { border-color: var(--lp-good); } .lp-typed.lp-wrong .lp-input { border-color: var(--lp-bad); } .lp-typed.lp-close .lp-input { border-color: var(--lp-close); }
.lp-keys { display: flex; flex-wrap: wrap; gap: 6px; }
.lp-k { min-width: 36px; height: 36px; border-radius: 9px; border: 1px solid var(--lp-line-2); background: var(--lp-card); cursor: pointer; font-size: 16px; }
.lp-k:hover { border-color: var(--lp-accent); }
.lp-wc { font-size: 12.5px; color: var(--lp-faint); margin-top: 6px; }
.lp-sentence { font-size: 20px; line-height: 2.3; white-space: pre-wrap; overflow-wrap: anywhere; }
.lp-blank { font: inherit; font-size: 19px; color: var(--lp-text); background: color-mix(in srgb, var(--lp-accent) 7%, transparent); border: 0; border-bottom: 2.5px solid var(--lp-accent); border-radius: 6px 6px 2px 2px; padding: 2px 8px; margin: 0 3px; text-align: center; outline: none; min-width: 5ch; user-select: text; }
.lp-blank:focus { background: color-mix(in srgb, var(--lp-accent) 14%, transparent); }
.lp-slot { display: inline-block; min-width: 88px; padding: 2px 12px; margin: 0 3px; border: 0; border-bottom: 2.5px dashed var(--lp-line-2); background: var(--lp-card-2); border-radius: 8px 8px 2px 2px; cursor: pointer; line-height: 1.6; vertical-align: baseline; font-size: 18px; }
.lp-slot.lp-focus { border-bottom-color: var(--lp-accent); }
.lp-slot.lp-filled { background: var(--lp-card); border: 1.5px solid var(--lp-line-2); border-bottom-width: 2.5px; }
.lp-blank.lp-right, .lp-slot.lp-right { border-bottom-color: var(--lp-good); background: color-mix(in srgb, var(--lp-good) 12%, transparent); }
.lp-blank.lp-wrong, .lp-slot.lp-wrong { border-bottom-color: var(--lp-bad); background: color-mix(in srgb, var(--lp-bad) 10%, transparent); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--lp-bad) 60%, transparent); }
.lp-fix { font-size: 15px; font-weight: 700; color: var(--lp-good); margin-right: 6px; }
.lp-bank { display: flex; flex-wrap: wrap; gap: 9px; justify-content: center; padding-top: 6px; }
.lp-tile { padding: 9px 15px; border-radius: 12px; border: 1.5px solid var(--lp-line-2); background: var(--lp-card); font-size: 17px; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,.05); transition: transform .08s, border-color .12s; animation: lp-in .18s ease; }
button.lp-tile:hover:not(:disabled) { border-color: var(--lp-accent); }
.lp-tile:active:not(:disabled) { transform: scale(.96); }
.lp-tile.lp-used, .lp-ghost-tile { visibility: visible; color: transparent; background: var(--lp-card-2); border-color: transparent; box-shadow: none; cursor: default; animation: none; }
.lp-line { min-height: 64px; display: flex; flex-wrap: wrap; gap: 9px; align-items: center; align-content: center; padding: 10px 12px; border-radius: 16px; border: 2px dashed var(--lp-line-2); background: color-mix(in srgb, var(--lp-card) 55%, transparent); }
.lp-line.lp-empty-line::before { content: 'Tap the words below'; color: var(--lp-faint); font-size: 14px; }
.lp-line.lp-right { border-style: solid; border-color: var(--lp-good); } .lp-line.lp-wrong { border-style: solid; border-color: var(--lp-bad); }
.lp-words { display: flex; flex-direction: column; gap: 18px; }
.lp-order { display: flex; flex-direction: column; gap: 9px; }
.lp-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px 8px 8px; border-radius: 12px; border: 1.5px solid var(--lp-line-2); background: var(--lp-card); font-size: 16px; outline: none; transition: box-shadow .12s; }
.lp-row:focus-visible { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lp-accent) 30%, transparent); }
.lp-row.lp-dragging { border-color: var(--lp-accent); box-shadow: 0 8px 22px rgba(0,0,0,.14); position: relative; z-index: 2; }
.lp-grip { display: grid; place-items: center; width: 28px; height: 34px; color: var(--lp-faint); cursor: grab; touch-action: none; }
.lp-row-n { width: 24px; height: 24px; border-radius: 50%; background: var(--lp-card-2); display: grid; place-items: center; font-size: 12.5px; font-weight: 700; color: var(--lp-dim); flex: none; }
.lp-row-t { flex: 1; overflow-wrap: anywhere; }
.lp-mv { width: 32px; height: 32px; }
.lp-locked .lp-mv, .lp-locked .lp-grip { visibility: hidden; }
.lp-sort { display: flex; flex-direction: column; gap: 16px; }
.lp-tray { min-height: 56px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding: 10px; border-radius: 14px; background: var(--lp-card-2); }
.lp-tray-done { color: var(--lp-faint); font-size: 13.5px; }
.lp-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.lp-group { border-radius: 14px; border: 2px dashed var(--lp-line-2); background: var(--lp-card); padding: 10px; min-height: 120px; cursor: pointer; transition: border-color .12s, background .12s; }
.lp-group.lp-target:hover { border-color: var(--lp-accent); background: color-mix(in srgb, var(--lp-accent) 6%, var(--lp-card)); }
.lp-gname { font-weight: 700; font-size: 14.5px; margin-bottom: 8px; text-align: center; color: var(--lp-dim); }
.lp-gbody { display: flex; flex-wrap: wrap; gap: 7px; justify-content: center; }
.lp-chip { font-size: 15px; padding: 7px 12px; touch-action: none; }
.lp-chip.lp-sel { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lp-accent) 28%, transparent); }
.lp-chip-fix { display: block; font-size: 12px; color: var(--lp-good); font-weight: 700; }
.lp-drag-ghost { position: fixed; z-index: 99999; pointer-events: none; transform: translate(-50%, -60%) rotate(-3deg); box-shadow: 0 10px 26px rgba(0,0,0,.2); font: 15px var(--font, system-ui, sans-serif); padding: 7px 12px; border-radius: 12px; border: 1.5px solid #6366f1; background: #fff; color: #15171b; }
.lp-hotwrap { display: flex; justify-content: center; }
.lp-hot { position: relative; display: inline-block; cursor: crosshair; border-radius: 12px; overflow: hidden; border: 1px solid var(--lp-line); max-width: 100%; }
.lp-hot.lp-locked { cursor: default; }
.lp-hot-img { display: block; max-width: 100%; max-height: 420px; }
.lp-marker { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; background: var(--lp-accent); border: 3px solid #fff; box-shadow: 0 2px 8px rgba(0,0,0,.35); pointer-events: none; animation: lp-pop .2s ease; }
.lp-marker.lp-right { background: var(--lp-good); } .lp-marker.lp-wrong { background: var(--lp-bad); }
.lp-zone { position: absolute; border: 3px dashed var(--lp-good); background: color-mix(in srgb, var(--lp-good) 18%, transparent); border-radius: 8px; pointer-events: none; }
.lp-cardwrap { display: flex; justify-content: center; perspective: 1400px; }
.lp-card { position: relative; width: 100%; max-width: 560px; min-height: 280px; cursor: pointer; outline: none; }
.lp-card:focus-visible .lp-face { box-shadow: 0 0 0 4px color-mix(in srgb, var(--lp-accent) 30%, transparent); }
.lp-card-in { position: absolute; inset: 0; transition: transform .5s cubic-bezier(.3,.8,.3,1); transform-style: preserve-3d; }
.lp-card.lp-flipped .lp-card-in { transform: rotateY(180deg); }
.lp-face { position: absolute; inset: 0; backface-visibility: hidden; border-radius: 20px; border: 1.5px solid var(--lp-line-2); background: var(--lp-card); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 28px; text-align: center; box-shadow: 0 6px 24px rgba(0,0,0,.07); }
.lp-back { transform: rotateY(180deg); border-color: color-mix(in srgb, var(--lp-accent) 45%, var(--lp-line-2)); background: color-mix(in srgb, var(--lp-accent) 5%, var(--lp-card)); }
.lp-card-t { font-size: 26px; font-weight: 650; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.lp-card-sub { font-size: 15px; color: var(--lp-dim); white-space: pre-wrap; }
.lp-card-ref { position: absolute; top: 14px; left: 18px; right: 52px; font-size: 13px; color: var(--lp-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
.lp-card-tip { position: absolute; bottom: 14px; font-size: 12.5px; color: var(--lp-faint); }
.lp-card-img { max-width: 80%; max-height: 140px; object-fit: contain; border-radius: 10px; }
.lp-card-say { position: absolute; top: 10px; right: 10px; z-index: 2; }
.lp-speak { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 10px 0; }
.lp-say { font-size: 27px; font-weight: 650; text-align: center; white-space: pre-wrap; user-select: text; }
.lp-mic-row { display: flex; justify-content: center; }
.lp-mic { width: 84px; height: 84px; border-radius: 50%; border: 0; background: var(--lp-accent); color: #fff; display: grid; place-items: center; cursor: pointer; box-shadow: 0 6px 18px color-mix(in srgb, var(--lp-accent) 35%, transparent); }
.lp-mic.lp-on { background: var(--lp-bad); animation: lp-pulse 1.2s ease infinite; }
.lp-said { color: var(--lp-dim); font-size: 14.5px; min-height: 20px; text-align: center; }
.lp-open { display: flex; flex-direction: column; }
.lp-foot { flex: none; border-top: 1px solid var(--lp-line); background: var(--lp-card); transition: background .2s, border-color .2s; }
.lp-foot.lp-hide { display: none; }
.lp-foot-in { max-width: 860px; margin: 0 auto; display: flex; align-items: center; gap: 10px; padding: 14px 24px; min-height: 74px; flex-wrap: wrap; }
.lp-grow { flex: 1; }
.lp-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 11px 22px; border-radius: 12px; border: 1.5px solid transparent; font-weight: 650; font-size: 15px; cursor: pointer; transition: filter .12s, background .12s, transform .08s; }
.lp-btn:active:not(:disabled) { transform: scale(.98); }
.lp-btn:disabled { opacity: .42; cursor: default; }
.lp-btn .lp-key { background: transparent; color: inherit; border-color: currentColor; opacity: .7; min-width: 22px; height: 22px; }
.lp-primary { background: var(--lp-accent); color: #fff !important; min-width: 128px; }
.lp-primary:hover:not(:disabled) { filter: brightness(1.07); }
.lp-ghost { background: transparent; border-color: var(--lp-line-2); color: var(--lp-dim) !important; }
.lp-ghost:hover:not(:disabled) { background: var(--lp-card-2); color: var(--lp-text) !important; }
.lp-small { padding: 6px 12px; font-size: 13.5px; }
.lp-wait button { opacity: .6; pointer-events: none; }
.lp-hint { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 10px; background: color-mix(in srgb, #eab308 14%, transparent); color: var(--lp-text); font-size: 14px; max-width: 520px; }
.lp-hint svg { color: #ca8a04; flex: none; }
.lp-foot.lp-good { background: color-mix(in srgb, var(--lp-good) 11%, var(--lp-card)); border-top-color: color-mix(in srgb, var(--lp-good) 45%, transparent); }
.lp-foot.lp-bad { background: color-mix(in srgb, var(--lp-bad) 9%, var(--lp-card)); border-top-color: color-mix(in srgb, var(--lp-bad) 40%, transparent); }
.lp-foot.lp-close { background: color-mix(in srgb, var(--lp-close) 11%, var(--lp-card)); border-top-color: color-mix(in srgb, var(--lp-close) 45%, transparent); }
.lp-fb { align-items: flex-start; animation: lp-up .22s ease; }
.lp-fb-icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; color: #fff; flex: none; background: var(--lp-good); }
.lp-bad .lp-fb-icon { background: var(--lp-bad); } .lp-close .lp-fb-icon { background: var(--lp-close); }
.lp-fb-body { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.lp-fb-title { font-size: 19px; font-weight: 750; color: var(--lp-good); }
.lp-bad .lp-fb-title { color: var(--lp-bad); } .lp-close .lp-fb-title { color: var(--lp-close); }
.lp-fb-ans, .lp-fb-said { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.lp-fb-lbl { font-size: 12.5px; font-weight: 700; color: var(--lp-dim); text-transform: uppercase; letter-spacing: .03em; }
.lp-fb-val { font-size: 16px; font-weight: 600; white-space: pre-wrap; user-select: text; }
.lp-fb-why { font-size: 14.5px; color: var(--lp-dim); white-space: pre-wrap; max-width: 600px; user-select: text; }
.lp-fb-why.lp-ai { border-left: 3px solid var(--lp-accent); padding-left: 10px; }
.lp-cont { align-self: center; }
.lp-good .lp-cont { background: var(--lp-good); } .lp-bad .lp-cont { background: var(--lp-bad); } .lp-close .lp-cont { background: var(--lp-close); }
.lp-fb-judge { display: flex; gap: 8px; align-self: center; }
.lp-end { width: 100%; max-width: 620px; margin: auto; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 24px 0 40px; text-align: center; animation: lp-in .35s ease; }
.lp-end-icon { width: 72px; height: 72px; border-radius: 22px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, var(--lp-accent), color-mix(in srgb, var(--lp-accent) 60%, #f59e0b)); box-shadow: 0 10px 26px color-mix(in srgb, var(--lp-accent) 35%, transparent); }
.lp-end-h { margin: 4px 0 0; font-size: 28px; font-weight: 800; }
.lp-end-sub { color: var(--lp-dim); font-size: 15px; }
.lp-ring { width: 128px; height: 128px; }
.lp-ring-t { fill: none; stroke: var(--lp-card-3); stroke-width: 11; }
.lp-ring-f { fill: none; stroke: var(--lp-accent); stroke-width: 11; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 60px 60px; transition: stroke-dasharray .8s ease; }
.lp-ring-l { font: 800 25px var(--lp-font); fill: var(--lp-text); }
.lp-stats { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }
.lp-stat { min-width: 104px; padding: 10px 14px; border-radius: 14px; background: var(--lp-card); border: 1px solid var(--lp-line); }
.lp-stat-v { display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 20px; font-weight: 800; }
.lp-stat-v svg { color: var(--lp-accent); }
.lp-stat-l { font-size: 12px; color: var(--lp-faint); font-weight: 600; }
.lp-star { color: var(--lp-card-3); display: inline-flex; } .lp-star svg { color: inherit !important; fill: currentColor; }
.lp-star.on { color: #f59e0b; }
.lp-goal { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--lp-dim); font-weight: 600; }
.lp-goal-bar { width: 140px; height: 8px; border-radius: 99px; background: var(--lp-card-3); overflow: hidden; }
.lp-goal-fill { height: 100%; background: #f59e0b; border-radius: 99px; }
.lp-goal.lp-met { color: #b45309; }
.lp-end-note { font-size: 14px; color: var(--lp-dim); }
.lp-review { width: 100%; text-align: left; border: 1px solid var(--lp-line); border-radius: 14px; background: var(--lp-card); }
.lp-review summary { cursor: pointer; padding: 12px 16px; font-weight: 650; color: var(--lp-dim); }
.lp-rev-list { margin: 0; padding: 0 16px 12px 16px; list-style: none; display: flex; flex-direction: column; gap: 10px; max-height: 320px; overflow: auto; }
.lp-rev-list li { display: flex; gap: 10px; align-items: flex-start; }
.lp-rev-mark { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; color: #fff; flex: none; background: var(--lp-good); margin-top: 1px; }
.lp-rev-bad .lp-rev-mark { background: var(--lp-bad); } .lp-rev-open .lp-rev-mark { background: var(--lp-close); }
.lp-rev-q { font-weight: 600; user-select: text; }
.lp-rev-g { font-size: 13.5px; color: var(--lp-dim); user-select: text; }
.lp-rev-e { font-size: 13.5px; color: var(--lp-good); font-weight: 600; white-space: pre-wrap; user-select: text; }
.lp-end-btns { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 6px; }
.lp-empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 6px; color: var(--lp-dim); }
.lp-toast { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); background: var(--lp-text); color: var(--lp-bg); padding: 10px 16px; border-radius: 10px; font-size: 14px; z-index: 5; }
.lp-confetti { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 6; }
.lp-confetti i { position: absolute; top: -12px; width: 9px; height: 14px; border-radius: 2px; animation: lp-fall 2.6s cubic-bezier(.2,.6,.4,1) forwards; }
@keyframes lp-fall { to { top: 105%; transform: rotate(540deg) translateX(40px); opacity: .9; } }
@keyframes lp-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes lp-up { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes lp-pop { 0% { transform: scale(.6); } 70% { transform: scale(1.12); } 100% { transform: scale(1); } }
@keyframes lp-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(220,38,38,.45); } 50% { box-shadow: 0 0 0 14px rgba(220,38,38,0); } }
@media (max-width: 560px) { .lp-prompt { font-size: 20px; } .lp-match { gap: 8px; } .lp-m { font-size: 14.5px; padding: 8px 10px; } .lp-foot-in { padding: 12px 14px; } .lp-stage { padding: 6px 14px 18px; } .lp-primary { min-width: 0; } }
@media (prefers-reduced-motion: reduce) { .lp * { animation: none !important; transition: none !important; } }
`;
