// Enterprise Learn: the page learners open on their own devices to join a live class. The class server on the
// teacher's computer serves it; it only talks to that server, which checks every answer. All text from the class
// (names, questions) goes into the page as text, never as HTML.
import { createPlayer } from './player.js';

export const STUDENT_CSS = `
*,*::before,*::after{box-sizing:border-box}html,body{margin:0;height:100%}
body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:#f4f5fa;color:#151826;-webkit-text-size-adjust:100%}
#app{min-height:100%;display:flex;flex-direction:column}
.lc-top{display:flex;align-items:center;gap:10px;padding:10px 16px;background:#fff;border-bottom:1px solid #e3e6ee;font-size:14px}
.lc-dot{width:10px;height:10px;border-radius:50%;background:var(--c,#6366f1);flex:none}.lc-top b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lc-me{color:#5b6275;white-space:nowrap}.lc-pts{font-weight:700;color:var(--c,#6366f1);white-space:nowrap}
.lc-center{flex:1;display:grid;place-items:center;padding:20px}
.lc-card{width:100%;max-width:420px;background:#fff;border:1px solid #e3e6ee;border-radius:20px;padding:26px 22px;box-shadow:0 10px 40px rgba(20,24,40,.07);display:flex;flex-direction:column;gap:12px;text-align:center}
.lc-card h1{margin:0;font-size:23px;line-height:1.25}.lc-card p{margin:0;color:#5b6275}
.lc-logo{width:56px;height:56px;border-radius:16px;margin:0 auto 4px;display:grid;place-items:center;background:var(--c,#6366f1);color:#fff;font-size:26px;font-weight:800}
.lc-in{height:52px;border:1.5px solid #cfd4df;border-radius:12px;padding:0 14px;font:inherit;font-size:18px;text-align:center;width:100%;background:#fff;color:inherit}
.lc-in:focus{outline:none;border-color:var(--c,#6366f1);box-shadow:0 0 0 3px color-mix(in srgb,var(--c,#6366f1) 22%,transparent)}
.lc-go{height:52px;border:0;border-radius:12px;background:var(--c,#6366f1);color:#fff;font:inherit;font-size:17px;font-weight:700;cursor:pointer;width:100%}
.lc-go:disabled{opacity:.55;cursor:default}.lc-err{color:#dc2626;font-size:14px;min-height:20px}
.lc-wait{display:flex;justify-content:center;gap:7px;margin:6px 0}.lc-wait i{width:10px;height:10px;border-radius:50%;background:var(--c,#6366f1);animation:lc-b 1.2s infinite ease-in-out}
.lc-wait i:nth-child(2){animation-delay:.15s}.lc-wait i:nth-child(3){animation-delay:.3s}
@keyframes lc-b{0%,80%,100%{transform:scale(.55);opacity:.45}40%{transform:scale(1);opacity:1}}
.lc-big{font-size:44px;font-weight:800;color:var(--c,#6366f1);line-height:1.1}
.lc-res{border-radius:14px;padding:14px;font-weight:700;font-size:18px}.lc-res.ok{background:#dcfce7;color:#166534}.lc-res.no{background:#fee2e2;color:#991b1b}.lc-res.wait{background:#eef0f6;color:#3b4256}
.lc-ans{font-size:15px;color:#3b4256}.lc-ans b{color:#151826}
.lc-pod{display:flex;flex-direction:column;gap:8px;text-align:left}.lc-pod div{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#f4f5fa}
.lc-pod span{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:#e3e6ee;flex:none}.lc-pod div:first-child span{background:#fbbf24;color:#422006}
.lc-pod b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lc-pod em{font-style:normal;color:#5b6275}
.lc-play{flex:1;display:flex;flex-direction:column;min-height:0}.lc-play>.lp{flex:1}
.lc-foot{text-align:center;color:#8a90a2;font-size:12.5px;padding:10px}
.lc-together .lp-top{display:none}.lc-qn{font-weight:600;color:#5b6275;white-space:nowrap}
@media (prefers-color-scheme:dark){body{background:#0f1117;color:#e8eaf2}.lc-top,.lc-card{background:#171a23;border-color:#2a2f3d}.lc-card p,.lc-me,.lc-ans{color:#9aa1b5}.lc-ans b{color:#e8eaf2}
.lc-in{background:#0f1117;border-color:#2a2f3d}.lc-pod div{background:#0f1117}.lc-pod span{background:#2a2f3d}.lc-res.wait{background:#20242f;color:#c9cede}}
`;

const POLL = 1200;

function main() {
  const app = document.getElementById('app');
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k)); return e; };
  const KEY = 'enterprise-class:' + location.pathname;
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } };
  const keep = (v) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* private mode */ } };
  let me = load(); let timer = null; let player = null; let shownIndex = -1; let lastPhase = null; let selfStarted = false; let ended = false;

  async function api(op, body = {}) {
    const r = await fetch(`api/${op}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: me?.sid, key: me?.key, ...body }) });
    let j = null; try { j = await r.json(); } catch { /* not JSON */ }
    if (!r.ok) { const e = new Error(j?.error || (r.status === 410 ? 'The class has ended.' : `The class did not answer (${r.status}).`)); e.data = j || {}; e.status = r.status; throw e; }
    return j;
  }
  const color = () => (/^#[0-9a-f]{6}$/i.test(me?.course?.color || '') ? me.course.color : '#6366f1');
  const paint = () => document.documentElement.style.setProperty('--c', color());
  const topBar = (pts, qn) => el('div', 'lc-top', el('span', 'lc-dot'), el('b', null, me?.course?.title || 'Class'), qn ? el('span', 'lc-qn', qn) : null, pts != null ? el('span', 'lc-pts', `${pts} points`) : null, el('span', 'lc-me', me?.name || ''));
  const screen = (...kids) => { stopPlayer(); app.replaceChildren(topBar(), el('div', 'lc-center', el('div', 'lc-card', ...kids))); };
  const dots = () => el('div', 'lc-wait', el('i'), el('i'), el('i'));
  function stopPlayer() { if (player) { player.destroy(); player = null; } }

  /* ---------- joining ---------- */
  function joinScreen(msg = '') {
    stopPlayer(); clearInterval(timer);
    const name = el('input', 'lc-in'); name.maxLength = 40; name.placeholder = 'Your name'; name.autocomplete = 'nickname'; name.setAttribute('aria-label', 'Your name'); name.enterKeyHint = 'go';
    const err = el('div', 'lc-err', msg); const go = el('button', 'lc-go', 'Join the class'); go.type = 'button';
    const join = async () => {
      const v = name.value.trim(); if (!v) { name.focus(); return; }
      go.disabled = true; err.textContent = '';
      try { const j = await api('join', { name: v }); me = { sid: j.sid, key: j.key, name: j.name, mode: j.mode, course: j.course, lesson: j.lesson }; keep(me); paint(); waitScreen(); startPolling(); }
      catch (e) { err.textContent = e.message; go.disabled = false; }
    };
    go.onclick = join; name.onkeydown = (e) => { if (e.key === 'Enter') join(); };
    app.replaceChildren(el('div', 'lc-center', el('div', 'lc-card', el('div', 'lc-logo', '✓'), el('h1', null, 'Join the class'), el('p', null, 'Type your name so your teacher knows who you are.'), name, go, err)),
      el('div', 'lc-foot', 'Enterprise Learn · the class runs on your teacher’s computer'));
    setTimeout(() => name.focus(), 50);
  }
  function waitScreen() { screen(el('h1', null, `You’re in, ${me.name}!`), el('p', null, me.lesson?.title ? `“${me.lesson.title}” starts when your teacher is ready.` : 'The class starts when your teacher is ready.'), dots()); }

  /* ---------- following the class ---------- */
  function startPolling() { clearInterval(timer); tick(); timer = setInterval(tick, POLL); }
  let ticking = false;
  async function tick() {
    if (ticking || ended) return; ticking = true;
    try { const s = await api('state'); onState(s); }
    catch (e) {
      if (e.data?.removed) { ended = true; clearInterval(timer); keep(null); screen(el('h1', null, 'You left the class'), el('p', null, e.message)); }
      else if (e.data?.rejoin) { keep(null); me = null; joinScreen('Please join again.'); }
      else if (e.status === 410 || e.status === 404) { ended = true; clearInterval(timer); if (!player) screen(el('h1', null, 'The class has ended'), el('p', null, 'Thank you for taking part!')); }
    } finally { ticking = false; }
  }
  function onState(s) {
    const changed = s.phase !== lastPhase; lastPhase = s.phase;
    if (s.phase === 'lobby') { if (changed) waitScreen(); return; }
    if (s.phase === 'end') { if (changed) endScreen(s); return; }
    if (s.mode === 'self') { if (!selfStarted) { selfStarted = true; startSelf(); } return; }
    // together: one question at a time, led by the teacher
    if (s.index !== shownIndex) { shownIndex = s.index; if (s.answered) answeredScreen(s); else questionScreen(s); return; }
    if (s.phase === 'reveal' && changed) answeredScreen(s);
  }

  /* ---------- at your own pace ---------- */
  async function startSelf() {
    try {
      const { lesson, done } = await api('lesson'); const doneSet = new Set(done || []);
      const left = lesson.questions.filter((q) => !doneSet.has(q.id));
      if (!left.length) { const f = await api('finish'); return finishedScreen(f.me); }
      const host = el('div', 'lc-play'); stopPlayer(); app.replaceChildren(topBar(), host);
      player = createPlayer(host, { lesson: { ...lesson, questions: left }, course: { title: me.course.title, lang: me.course.lang, target: me.course.target, color: color() },
        media, remote: { check: (q, response) => api('answer', { qid: q.id, response }) }, closable: false,
        onFinish: async () => { try { await api('finish'); } catch { /* the class may have ended */ } return null; } });
      player.focus?.();
    } catch (e) { selfStarted = false; screen(el('h1', null, 'Could not start'), el('p', null, e.message)); }
  }
  function finishedScreen(row) { screen(el('h1', null, 'All done!'), el('div', 'lc-big', `${row?.score ?? 0}%`), el('p', null, `${row?.right ?? 0} of ${row?.answered ?? 0} right. Your teacher can see your answers.`)); }

  /* ---------- together ---------- */
  function questionScreen(s) {
    const host = el('div', 'lc-play lc-together'); stopPlayer(); app.replaceChildren(topBar(s.points, `Question ${s.index + 1} of ${s.total}`), host);
    const lesson = { id: 'class', title: me.lesson?.title || '', settings: { mode: 'practice', retry: false, shuffleChoices: true }, questions: [s.question] };
    let result = null;
    player = createPlayer(host, { lesson, course: { title: me.course.title, lang: me.course.lang, target: me.course.target, color: color() }, media, closable: false, endScreen: false, sounds: true,
      remote: { check: async (q, response) => { result = await api('answer', { qid: q.id, response }); return result; } },
      onFinish: async () => { setTimeout(() => answeredScreen({ ...s, answered: true, result, points: (s.points || 0) + (result?.points || 0) }), 0); return null; } });
    player.focus?.();
  }
  function answeredScreen(s) {
    const r = s.result; const reveal = s.reveal;
    const box = !r ? el('div', 'lc-res wait', reveal ? 'Time is up' : 'Answer sent') : r.correct === true ? el('div', 'lc-res ok', `Right! +${r.points || 0} points`) : r.correct === null ? el('div', 'lc-res wait', 'Your teacher will mark this one') : el('div', 'lc-res no', 'Not this time');
    stopPlayer(); app.replaceChildren(topBar(s.points, `Question ${s.index + 1} of ${s.total}`), el('div', 'lc-center', el('div', 'lc-card', box,
      reveal || (r && r.correct === false) ? el('div', 'lc-ans', 'The answer: ', el('b', null, reveal?.expected || r?.expected || '')) : null,
      el('p', null, s.index + 1 < s.total ? 'Waiting for the next question…' : 'That was the last question.'), dots())));
  }
  function endScreen(s) {
    ended = true; clearInterval(timer); stopPlayer();
    const kids = [el('h1', null, 'The class has finished')];
    if (me.mode === 'together') {
      kids.push(el('div', 'lc-big', `${s.points || 0}`), el('p', null, s.rank ? `points · you came ${ordinal(s.rank)} of ${s.of}` : 'points'));
      if (s.top?.length) kids.push(el('div', 'lc-pod', ...s.top.map((x, i) => el('div', null, el('span', null, String(i + 1)), el('b', null, x.name), el('em', null, `${x.points}`)))));
    } else if (s.me) kids.push(el('div', 'lc-big', `${s.me.score}%`), el('p', null, `${s.me.right} of ${s.me.answered} right`));
    kids.push(el('p', null, 'Thank you for taking part!'));
    app.replaceChildren(topBar(), el('div', 'lc-center', el('div', 'lc-card', ...kids)));
    keep(null);
  }
  const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const media = (ref) => (ref && typeof ref.m === 'string' && /^[\w-]{1,80}$/.test(ref.m) ? `m/${ref.m}` : '');

  if (me?.sid) { paint(); waitScreen(); startPolling(); } else joinScreen();
}

if (typeof document !== 'undefined' && document.getElementById('app')) main();
