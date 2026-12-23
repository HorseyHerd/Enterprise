// Enterprise Learn: sharing a course. A single web page that works offline in any browser (the lesson player inside
// it, progress kept in the browser, a results file for the teacher), the same page as a SCORM 1.2 package for learning
// platforms, printable worksheets with an answer key, the course file (.elearn), and questions as GIFT, QTI 1.2 or CSV
// for other quiz tools. Also reads course files, results files, CSV question lists and GIFT.
import { h, escapeHtml, blobToDataURL, dataURLToBlob } from '../../core/dom.js';
const UI = () => import('../../core/ui.js'); // dialogs only: the formats below also run outside a browser (tests)
import { zip } from '../../core/zip.js';
import { TYPES, parseBlanks, blanksOf, tilesOf, expectedText, fmtNumber, shuffle, rng } from './quiz.js';
import * as M from './model.js';
import { readPairs, fromCompact } from './make.js';
import { PLAYER_CSS } from './player.js';

const safeName = (s) => String(s || 'Course').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Course';
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const xml = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const IMG_MIME = /^image\/(png|jpe?g|gif|webp|svg\+xml)$/i, AUDIO_MIME = /^audio\/[\w.+-]+$/i;
const MAX_ASSET = 25e6;

/* ============================== Media ============================== */
/** A deep copy that keeps every id, so results from learners map back to these lessons and questions. */
const copyOf = (course) => { const c = JSON.parse(JSON.stringify(course)); delete c.sample; return c; };
const refsOf = (q) => [['image', q], ['audio', q], ['backImage', q], ...(q.choices || []).map((c) => ['image', c]), ...(q.pairs || []).map((p) => ['image', p])].filter(([k, o]) => o[k]);
/** A copy of the course with every picture and sound inline as a data URL (for files that must stand alone). */
async function inlineMedia(course, project) {
  const c = copyOf(course); const cache = new Map();
  for (const { lesson } of M.allLessons(c)) for (const q of lesson.questions) {
    delete q.ai; delete q.made;
    for (const [k, o] of refsOf(q)) {
      const ref = o[k]; if (ref.src) continue;
      if (!ref.asset) { delete o[k]; continue; }
      if (!cache.has(ref.asset)) cache.set(ref.asset, project.assets.blob(ref.asset).then((b) => (b ? blobToDataURL(b) : null)).catch(() => null));
      const url = await cache.get(ref.asset); if (url) o[k] = { src: url }; else delete o[k];
    }
  }
  return c;
}

/* ============================== The course file ============================== */
async function elearnFile(course, project) {
  const c = copyOf(course); const assets = {};
  for (const id of M.assetIds(c)) {
    const rec = project.assets.get(id); const b = await project.assets.blob(id).catch(() => null); if (!b) continue;
    assets[id] = { name: rec?.name || 'media', mime: b.type || rec?.mime || '', data: await blobToDataURL(b) };
  }
  return new Blob([JSON.stringify({ format: 'enterprise-learn', v: 1, made: Date.now(), course: c, assets })], { type: 'application/json' });
}

/* ============================== The web page ============================== */
let codeCache = null;
async function playerCode() {
  if (codeCache) return codeCache;
  const get = async (f) => { const r = await fetch(new URL(f, import.meta.url)); if (!r.ok) throw new Error(`could not read ${f}`); return r.text(); };
  const [quiz, player] = await Promise.all([get('./quiz.js'), get('./player.js')]);
  codeCache = `const Q = ${asIIFE(quiz)};\nconst PL = ${asIIFE(player)};`;
  return codeCache;
}
/** An ES module as an expression: its exports become the returned object; `import {…} from './quiz.js'` reads Q. */
export function asIIFE(src) {
  const names = [];
  let body = src.replace(/^import\s*\{([^}]*)\}\s*from\s*'\.\/quiz\.js';?[ \t]*$/m, (_, list) => `const {${list.replace(/\s+as\s+/g, ': ')}} = Q;`);
  if (/^\s*import\s/m.test(body)) throw new Error('the lesson player has an import that the web page cannot include');
  body = body.replace(/^export\s+(async\s+function\*?|function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  body = body.replace(/^export\s*\{([^}]*)\};?[ \t]*$/gm, (_, list) => { for (const part of list.split(',').map((x) => x.trim()).filter(Boolean)) { const [a, b] = part.split(/\s+as\s+/); names.push(b ? `${b}: ${a}` : a); } return ''; });
  return `(function () {\n${body}\nreturn { ${names.join(', ')} };\n})()`;
}
const SEED = 0x2f6b9a31;
function scramble(text, seed = SEED) {
  const bytes = new TextEncoder().encode(text); let x = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; bytes[i] ^= x & 255; }
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The page's own code. It runs in the learner's browser and must use only its arguments. */
function pageApp(Q, PL, packed, MODE, OPTS) {
  'use strict';
  const unpack = (b64, seed) => { const s = atob(b64); const bytes = new Uint8Array(s.length); let x = seed >>> 0; for (let i = 0; i < s.length; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; bytes[i] = s.charCodeAt(i) ^ (x & 255); } return new TextDecoder().decode(bytes); };
  const course = JSON.parse(unpack(packed, OPTS.seed));
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k)); return e; };
  const btn = (cls, kids, onClick, title) => { const b = el('button', cls, kids); b.type = 'button'; b.onclick = onClick; if (title) b.title = title; return b; };
  const app = document.getElementById('app'); const DAY = 864e5;
  const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const prevDay = (k) => { const [y, m, d] = k.split('-').map(Number); return dayKey(new Date(y, m - 1, d - 1, 12).getTime()); };
  const lessons = course.units.flatMap((u) => u.lessons.map((l) => ({ unit: u, lesson: l }))).filter((x) => x.lesson.questions.length);
  const KEY = 'enterprise-learn:' + course.id;
  let mem = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return mem; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { mem = S; } };
  const S = Object.assign({ name: '', xp: 0, days: {}, streak: { n: 0, last: null, best: 0 }, lessons: {}, runs: [] }, load() || {});
  /* -------- SCORM 1.2 -------- */
  let api = null; const t0 = Date.now();
  if (MODE === 'scorm') {
    const find = (w) => { for (let i = 0; w && i < 12; i++) { try { if (w.API) return w.API; } catch { return null; } if (w.parent === w) break; w = w.parent; } return null; };
    api = find(window) || (window.opener ? find(window.opener) : null);
    if (api) {
      try { api.LMSInitialize(''); const nm = api.LMSGetValue('cmi.core.student_name'); if (nm && !S.name) S.name = String(nm).split(',').reverse().join(' ').trim().slice(0, 60);
        const sd = api.LMSGetValue('cmi.suspend_data'); if (sd) { const best = JSON.parse(sd); for (const [id, pct] of Object.entries(best)) { const L = S.lessons[id] || { best: 0, stars: 0, runs: 0 }; L.best = Math.max(L.best, pct / 100); L.stars = Math.max(L.stars, starsFor(pct / 100)); S.lessons[id] = L; } }
        if (api.LMSGetValue('cmi.core.lesson_status') === 'not attempted') api.LMSSetValue('cmi.core.lesson_status', 'incomplete');
        api.LMSCommit('');
      } catch (e) { console.warn('SCORM', e); }
      let finished = false; const fin = () => { if (finished) return; finished = true; try { report(); api.LMSFinish(''); } catch { /* the platform has gone */ } };
      addEventListener('pagehide', fin); addEventListener('beforeunload', fin);
    }
  }
  function starsFor(a) { return a >= 0.95 ? 3 : a >= 0.8 ? 2 : 1; }
  function report() {
    if (!api) return;
    const pcts = lessons.map(({ lesson }) => Math.round((S.lessons[lesson.id]?.best || 0) * 100));
    const score = pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : 0;
    const allDone = lessons.every(({ lesson }) => S.lessons[lesson.id]?.stars);
    const secs = (Date.now() - t0) / 1000; const hh = String(Math.floor(secs / 3600)).padStart(4, '0'), mm = String(Math.floor((secs % 3600) / 60)).padStart(2, '0'), ss = (secs % 60).toFixed(2).padStart(5, '0');
    const sd = JSON.stringify(Object.fromEntries(lessons.map(({ lesson }, i) => [lesson.id, pcts[i]]).filter(([, p]) => p > 0)));
    try {
      api.LMSSetValue('cmi.core.score.min', '0'); api.LMSSetValue('cmi.core.score.max', '100'); api.LMSSetValue('cmi.core.score.raw', String(score));
      api.LMSSetValue('cmi.core.lesson_status', allDone ? (score >= OPTS.passMark ? 'passed' : 'failed') : 'incomplete');
      if (sd.length < 4000) api.LMSSetValue('cmi.suspend_data', sd);
      api.LMSSetValue('cmi.core.session_time', `${hh}:${mm}:${ss}`); api.LMSCommit('');
    } catch (e) { console.warn('SCORM', e); }
  }
  /* -------- Pages -------- */
  const streakNow = () => { const t = dayKey(); return S.streak.last === t || S.streak.last === prevDay(t) ? S.streak.n : 0; };
  function home() {
    const done = lessons.filter(({ lesson }) => S.lessons[lesson.id]?.stars).length;
    const next = lessons.find(({ lesson }) => !S.lessons[lesson.id]?.stars);
    const head = el('header', 'ep-head', el('div', 'ep-head-in', el('h1', null, course.title), course.desc ? el('p', null, course.desc) : null,
      el('div', 'ep-stats', el('span', null, `${S.xp} XP`), el('span', null, `${streakNow()} day streak`), el('span', null, `${done} of ${lessons.length} lessons done`),
        S.name ? el('span', 'ep-who', `Learning as ${S.name}`, MODE === 'web' ? btn('ep-link', 'change', () => askName(home)) : null) : null)));
    const list = el('main', 'ep-main');
    if (next) list.append(el('div', 'ep-next', el('div', null, el('small', null, done ? 'Continue' : 'Start here'), el('b', null, next.lesson.title)), btn('ep-go', 'Start', () => play(next.lesson))));
    let num = 0;
    for (const u of course.units) {
      const ls = u.lessons.filter((l) => l.questions.length); if (!ls.length) continue;
      const box = el('div', 'ep-lessons');
      for (const l of ls) {
        num++; const L = S.lessons[l.id]; const i = lessons.findIndex((x) => x.lesson === l);
        const locked = OPTS.inOrder && i > 0 && !S.lessons[lessons[i - 1].lesson.id]?.stars && !L?.stars;
        const b = btn('ep-ls' + (L?.stars ? ' done' : '') + (next?.lesson === l ? ' next' : ''), [el('span', 'ep-n', L?.stars ? '✓' : String(num)), el('span', 'ep-t', el('b', null, l.title), el('small', null, `${l.questions.length} questions${l.settings?.mode === 'test' ? ' · test' : ''}`), L?.stars ? el('span', 'ep-stars', '★'.repeat(L.stars) + '☆'.repeat(3 - L.stars)) : null)], () => play(l), locked ? 'Finish the lesson before this one first' : '');
        b.disabled = !!locked; box.append(b);
      }
      list.append(el('section', 'ep-unit', el('h2', null, u.title), box));
    }
    if (MODE === 'web' && OPTS.results) list.append(el('div', 'ep-results', el('div', null, el('b', null, 'Results for your teacher'), el('small', null, S.runs.length ? `${S.runs.length} finished ${S.runs.length === 1 ? 'lesson' : 'lessons'} saved in this browser.` : 'Finish a lesson, then save your results here to hand in.')),
      btn('ep-go ep-ghost', 'Save my results', () => saveResults(), 'Saves a file you can send to your teacher')));
    list.append(el('footer', 'ep-foot', 'Made with Enterprise Learn. Your progress stays in this browser.'));
    app.replaceChildren(head, list);
  }
  function askName(after) {
    const inp = el('input', 'ep-in'); inp.placeholder = 'Your name'; inp.maxLength = 60; inp.value = S.name || '';
    const go = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } S.name = v; save(); after(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    app.replaceChildren(el('div', 'ep-welcome', el('h1', null, course.title), course.desc ? el('p', null, course.desc) : null, el('label', null, 'What is your name?'), inp, btn('ep-go', 'Start learning', go)));
    setTimeout(() => inp.focus(), 30);
  }
  let player = null;
  function play(lesson) {
    const host = el('div', 'ep-play'); document.body.append(host); let firstTotal = null;
    const i = lessons.findIndex((x) => x.lesson === lesson); const nx = lessons[i + 1]?.lesson;
    player = PL.createPlayer(host, {
      lesson, course: { title: course.title, lang: course.lang, target: course.target, color: course.color, readAloud: !!course.readAloud },
      media: (ref) => (ref && typeof ref.src === 'string' && /^data:(image|audio)\//.test(ref.src) ? ref.src : ''),
      onFinish: async (sum) => {
        let mode = sum.mode; if (firstTotal == null) firstTotal = sum.total; else if (sum.total < firstTotal) mode = 'review';
        if (mode === 'test' && sum.passMark && !sum.passed) mode = 'review';
        const counted = sum.answers.filter((a) => a.correct != null); const right = counted.filter((a) => a.firstTry).length; const acc = counted.length ? right / counted.length : 1;
        let xp = 0; for (const a of counted) xp += a.firstTry ? 10 : (a.final ?? a.correct) ? 5 : 1; if (counted.length >= 3 && right === counted.length) xp += 15;
        const today = dayKey(); const before = S.days[today] || 0; S.days[today] = before + xp; S.xp += xp;
        if (S.streak.last !== today) { S.streak.n = S.streak.last === prevDay(today) ? S.streak.n + 1 : 1; S.streak.last = today; S.streak.best = Math.max(S.streak.best || 0, S.streak.n); }
        let stars = 0;
        if (mode === 'practice' || mode === 'test') { const L = S.lessons[lesson.id] || { best: 0, stars: 0, runs: 0 }; stars = starsFor(acc); L.best = Math.max(L.best, acc); L.stars = Math.max(L.stars, stars); L.runs++; L.last = Date.now(); S.lessons[lesson.id] = L; }
        if (firstTotal === sum.total) S.runs.push({ lessonId: lesson.id, lessonTitle: lesson.title, when: Date.now(), mode: sum.mode, percent: sum.percent, right: sum.right, counted: sum.counted, ms: sum.ms,
          answers: sum.answers.map((a) => ({ qid: a.qid, correct: a.correct == null ? null : !!a.correct, score: typeof a.score === 'number' ? a.score : a.correct ? 1 : 0, given: String(a.given || '').slice(0, 2000), open: a.type === 'open' || undefined })) });
        if (S.runs.length > 300) S.runs.splice(0, S.runs.length - 300);
        save(); report();
        return { xp, stars, streak: S.streak.n, todayXP: S.days[today], goal: 20, goalMet: before < 20 && S.days[today] >= 20 };
      },
      onExit: () => { player?.destroy(); host.remove(); player = null; home(); },
      next: nx ? { label: 'Next lesson', run: () => { player?.destroy(); host.remove(); player = null; play(nx); } } : undefined,
    });
    player.focus?.();
  }
  function saveResults() {
    if (!S.runs.length) { alert('Finish a lesson first. Your results are saved after each lesson.'); return; }
    const data = { format: 'enterprise-learn-result', v: 1, courseId: course.id, courseTitle: course.title, student: S.name || 'Learner', made: Date.now(), runs: S.runs };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `${(S.name || 'Learner').replace(/[\\/:*?"<>|]+/g, ' ')} - ${course.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)} results.json`;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  if (!S.name && MODE === 'web') askName(home); else home();
}

const PAGE_CSS = `
*,*::before,*::after{box-sizing:border-box}html,body{margin:0;height:100%}body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:#f6f7fb;color:#151826}
#app{min-height:100%}.ep-head{background:linear-gradient(125deg,var(--c),color-mix(in srgb,var(--c) 55%,#0f172a));color:#fff;padding:34px 22px 26px}
.ep-head-in,.ep-main{max-width:860px;margin:0 auto}.ep-head h1{margin:0;font-size:28px;letter-spacing:-.01em}.ep-head p{margin:6px 0 0;opacity:.92}
.ep-stats{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.ep-stats span{background:rgba(255,255,255,.16);border-radius:99px;padding:4px 12px;font-size:13px}
.ep-link{background:none;border:0;color:#fff;text-decoration:underline;cursor:pointer;font:inherit;padding:0 0 0 6px}
.ep-main{padding:20px 22px 40px}.ep-next{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid #e3e6ee;border-radius:16px;padding:16px 18px;margin-bottom:18px;box-shadow:0 4px 18px rgba(20,24,40,.05)}
.ep-next div{flex:1;min-width:0}.ep-next small{display:block;color:#667;font-size:12px;text-transform:uppercase;letter-spacing:.06em;font-weight:700}.ep-next b{font-size:18px}
.ep-go{border:0;border-radius:12px;background:var(--c);color:#fff;font:inherit;font-weight:700;padding:11px 20px;cursor:pointer}.ep-go:hover{filter:brightness(1.07)}
.ep-ghost{background:#fff;color:#151826;border:1px solid #d6dae4}.ep-unit h2{font-size:17px;margin:20px 0 10px}
.ep-lessons{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.ep-ls{display:flex;align-items:center;gap:12px;text-align:left;border:1px solid #e3e6ee;border-radius:14px;background:#fff;color:inherit;font:inherit;padding:12px 14px;cursor:pointer;min-height:70px}
.ep-ls:hover:not(:disabled){border-color:var(--c)}.ep-ls:disabled{opacity:.5;cursor:default}.ep-ls.next{border-color:var(--c);box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 18%,transparent)}
.ep-n{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;flex:none;font-weight:800;color:var(--c);background:color-mix(in srgb,var(--c) 13%,transparent)}
.ep-ls.done .ep-n{background:var(--c);color:#fff}.ep-t{display:flex;flex-direction:column;min-width:0}.ep-t small{color:#667}.ep-stars{color:#f59e0b;letter-spacing:1px}
.ep-results{display:flex;align-items:center;gap:14px;margin-top:26px;padding:14px 16px;border-radius:14px;border:1px dashed #c9cedb;background:#fff}.ep-results div{flex:1}.ep-results small{display:block;color:#667}
.ep-foot{margin-top:30px;color:#8a90a2;font-size:12.5px;text-align:center}
.ep-welcome{max-width:440px;margin:12vh auto 0;padding:28px;background:#fff;border-radius:18px;border:1px solid #e3e6ee;display:flex;flex-direction:column;gap:10px;box-shadow:0 10px 40px rgba(20,24,40,.08)}
.ep-welcome h1{margin:0;font-size:24px}.ep-welcome p{margin:0;color:#556}.ep-welcome label{font-weight:600;margin-top:8px}
.ep-in{height:44px;border:1px solid #cfd4df;border-radius:10px;padding:0 12px;font:inherit}.ep-in:focus{outline:2px solid var(--c);border-color:transparent}
.ep-play{position:fixed;inset:0;z-index:10;background:#fff;display:flex;flex-direction:column}.ep-play>.lp{flex:1}
@media (prefers-color-scheme:dark){body{background:#0f1117;color:#e8eaf2}.ep-next,.ep-ls,.ep-results,.ep-welcome,.ep-ghost{background:#171a23;border-color:#2a2f3d;color:#e8eaf2}.ep-t small,.ep-next small,.ep-results small,.ep-welcome p{color:#9aa1b5}.ep-in{background:#0f1117;color:#e8eaf2;border-color:#2a2f3d}.ep-play{background:#0f1117}}
`;

async function webPage(course, project, { mode = 'web', inOrder = !!course.inOrder, results = true, passMark = 70 } = {}) {
  const c = await inlineMedia(course, project);
  const code = await playerCode();
  const opts = { seed: SEED, inOrder, results, passMark: Math.max(0, Math.min(100, +passMark || 0)) };
  const js = `(function () {\n'use strict';\n${code}\n(${pageApp.toString()})(Q, PL, ${JSON.stringify(scramble(JSON.stringify(c)))}, ${JSON.stringify(mode)}, ${JSON.stringify(opts)});\n})();`.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const col = M.safeColor(course.color, '#6366f1');
  return `<!DOCTYPE html>
<html lang="${xml(course.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="generator" content="Enterprise Learn">
<title>${xml(course.title)}</title>
<style>:root{--c:${col};--lp-accent:${col}}${PAGE_CSS}${PLAYER_CSS}</style>
</head>
<body>
<div id="app"></div>
<noscript>This course needs JavaScript turned on.</noscript>
<script>${js}</script>
</body>
</html>`;
}

function scormManifest(course, passMark) {
  const id = String(course.id).replace(/[^\w.-]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="enterprise.learn.${id}" version="1" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="org1">
    <organization identifier="org1">
      <title>${xml(course.title)}</title>
      <item identifier="item1" identifierref="res1" isvisible="true">
        <title>${xml(course.title)}</title>
        <adlcp:masteryscore>${Math.round(passMark)}</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res1" type="webcontent" adlcp:scormtype="sco" href="index.html"><file href="index.html"/></resource>
  </resources>
</manifest>
`;
}

/* ============================== GIFT ============================== */
const gEsc = (s) => String(s ?? '').replace(/([~=#{}:\\])/g, '\\$1').replace(/\r?\n/g, '\\n');
export function toGIFT(course) {
  const out = []; let skipped = 0;
  for (const { unit, lesson } of M.allLessons(course)) {
    if (!lesson.questions.length) continue;
    out.push(`$CATEGORY: ${gEsc(course.title)}/${gEsc(unit.title)}/${gEsc(lesson.title)}`, '');
    lesson.questions.forEach((q, i) => {
      const title = `::${gEsc(`${lesson.title} ${i + 1}`)}::`; const fb = q.explain ? ` ####${gEsc(q.explain)}` : ''; const p = gEsc(q.prompt);
      let line = null;
      switch (q.type) {
        case 'choice': line = `${title}${p} {${q.choices.map((c) => `${q.answer.includes(c.id) ? '=' : '~'}${gEsc(c.text)}`).join(' ')}${fb}}`; break;
        case 'multi': { const r = q.choices.filter((c) => q.answer.includes(c.id)), w = q.choices.filter((c) => !q.answer.includes(c.id)); const pr = (100 / r.length).toFixed(5).replace(/\.?0+$/, ''), pw = w.length ? (-100 / w.length).toFixed(5).replace(/\.?0+$/, '') : '-100';
          line = `${title}${p} {${[...r.map((c) => `~%${pr}%${gEsc(c.text)}`), ...w.map((c) => `~%${pw}%${gEsc(c.text)}`)].join(' ')}${fb}}`; break; }
        case 'truefalse': line = `${title}${p} {${q.answer ? 'TRUE' : 'FALSE'}${fb}}`; break;
        case 'type': line = `${title}${p} {${q.answers.filter(Boolean).map((a) => `=${gEsc(a)}`).join(' ')}${fb}}`; break;
        case 'words': line = `${title}${p} {=${gEsc(q.answer)}${(q.alts || []).filter(Boolean).map((a) => ` =${gEsc(a)}`).join('')}${fb}}`; break;
        case 'number': line = `${title}${p}${q.unit ? ` (${gEsc(q.unit)})` : ''} {#${q.answer}${q.tolerance ? `:${q.tolerance}` : ''}${fb}}`; break;
        case 'match': line = `${title}${p} {${q.pairs.map((x) => `=${gEsc(x.left)} -> ${gEsc(x.right)}`).join(' ')}${fb}}`; break;
        case 'open': line = `${title}${p} {${fb}}`; break;
        case 'flashcard': line = `${title}${p} {=${gEsc(q.back)}${fb}}`; break;
        case 'blanks': { const bl = blanksOf(q.text); if (bl.length !== 1) { skipped++; break; } const parts = parseBlanks(q.text); const at = parts.findIndex((x) => x.answers);
          const before = parts.slice(0, at).map((x) => x.text).join(''), after = parts.slice(at + 1).map((x) => x.text).join('');
          line = `${title}${q.prompt ? gEsc(q.prompt) + ' ' : ''}${gEsc(before)}{${bl[0].answers.map((a) => `=${gEsc(a)}`).join(' ')}${fb}}${gEsc(after)}`; break; }
        default: skipped++;
      }
      if (line) out.push(line, '');
    });
  }
  return { text: out.join('\n'), skipped };
}
/** GIFT text → a course (one lesson per category; questions without one go in “Questions”). */
export function fromGIFT(text, title = 'Imported questions') {
  const src = String(text).replace(/\r/g, '').replace(/^\uFEFF/, '');
  const lessons = new Map(); let cat = 'Questions'; const blocks = []; let cur = [];
  for (const raw of src.split('\n')) {
    const line = raw.replace(/^\s*\/\/.*$/, '');
    if (/^\s*\$CATEGORY:/i.test(line)) { if (cur.length) { blocks.push({ cat, text: cur.join('\n') }); cur = []; } cat = line.replace(/^\s*\$CATEGORY:\s*/i, '').split('/').pop().trim() || 'Questions'; continue; }
    if (!line.trim()) { if (cur.length) { blocks.push({ cat, text: cur.join('\n') }); cur = []; } continue; }
    cur.push(line);
  }
  if (cur.length) blocks.push({ cat, text: cur.join('\n') });
  const unesc = (s) => s.replace(/\\n/g, '\n').replace(/\\([~=#{}:\\])/g, '$1').trim();
  const splitTop = (s, chars) => { const out = []; let buf = '', esc = false; for (const ch of s) { if (esc) { buf += '\\' + ch; esc = false; continue; } if (ch === '\\') { esc = true; continue; } if (chars.includes(ch)) { out.push({ mark: ch, text: buf }); buf = ''; continue; } buf += ch; } out.push({ mark: '', text: buf }); return out; };
  for (const b of blocks) {
    let t = b.text.trim(); t = t.replace(/^::((?:\\.|[^:])*)::/, '');
    const open = (() => { let esc = false; for (let i = 0; i < t.length; i++) { if (esc) { esc = false; continue; } if (t[i] === '\\') esc = true; else if (t[i] === '{') return i; } return -1; })();
    if (open < 0) continue; let close = -1; { let esc = false; for (let i = open + 1; i < t.length; i++) { if (esc) { esc = false; continue; } if (t[i] === '\\') esc = true; else if (t[i] === '}') { close = i; break; } } }
    if (close < 0) continue;
    const before = unesc(t.slice(0, open).replace(/^\[(html|moodle|plain|markdown)\]/i, '')), after = unesc(t.slice(close + 1)), inner = t.slice(open + 1, close);
    const [ansPart, ...fbParts] = inner.split('####'); const explain = fbParts.length ? unesc(fbParts.join(' ')) : undefined;
    const a = ansPart.trim(); let q = null;
    if (/^(T|TRUE|F|FALSE)(#.*)?$/i.test(a)) q = { type: 'truefalse', prompt: before, answer: /^T/i.test(a), explain };
    else if (a.startsWith('#')) { const v = unesc(a.slice(1).split(/(?<!\\)[=~]/)[0]).split('#')[0].trim(); let ans, tol = 0; if (v.includes('..')) { const [lo, hi] = v.split('..').map(Number); ans = (lo + hi) / 2; tol = Math.abs(hi - lo) / 2; } else { const [x, tl] = v.split(':').map(Number); ans = x; tol = tl || 0; } if (Number.isFinite(ans)) q = { type: 'number', prompt: before, answer: ans, tolerance: tol, explain }; }
    else if (!a) q = { type: 'open', prompt: before, sample: '', explain };
    else {
      const parts = splitTop(a, '=~'); const items = []; for (let i = 1; i < parts.length; i++) items.push({ mark: parts[i - 1].mark, text: parts[i].text });
      const clean = items.map((x) => { let s = x.text.replace(/#[\s\S]*$/, ''); let w = null; const m = s.match(/^\s*%(-?[\d.]+)%/); if (m) { w = +m[1]; s = s.slice(m[0].length); } return { right: x.mark === '=' || (w != null && w > 0), text: unesc(s), w, mark: x.mark }; }).filter((x) => x.text);
      if (clean.some((x) => x.text.includes('->'))) q = { type: 'match', prompt: before, pairs: clean.filter((x) => x.text.includes('->')).map((x) => x.text.split('->').map((s) => s.trim())) };
      else if (clean.some((x) => x.mark === '~')) { const right = clean.filter((x) => x.right).map((x) => x.text), wrong = clean.filter((x) => !x.right).map((x) => x.text);
        if (after) q = { type: 'choice', prompt: `${before} _____ ${after}`.trim(), answer: right[0], wrong, explain };
        else q = right.length > 1 ? { type: 'multi', prompt: before, answers: right, wrong, explain } : { type: 'choice', prompt: before, answer: right[0], wrong, explain }; }
      else { const answers = clean.map((x) => x.text); q = after ? { type: 'blanks', text: `${before} [${answers.map((x) => x.replace(/[[\]|]/g, '')).join('|')}] ${after}`.trim(), explain } : { type: 'type', prompt: before, answers, explain }; }
    }
    const made = q && fromCompact(q); if (!made) continue;
    if (!lessons.has(b.cat)) lessons.set(b.cat, []); lessons.get(b.cat).push(made);
  }
  if (!lessons.size) throw new Error('No GIFT questions were found in the file.');
  const c = M.newCourse(title); c.units[0].lessons = [...lessons].map(([name, qs]) => { const l = M.newLesson(name.slice(0, 140)); l.questions = qs; return l; });
  return c;
}

/* ============================== CSV ============================== */
const CSV_HEAD = ['Unit', 'Lesson', 'Type', 'Question', 'Answer', 'Other options', 'Explanation', 'Hint'];
function csvCell(v) { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }
export function toCSV(course) {
  const rows = [CSV_HEAD]; let skipped = 0; const J = (list) => list.filter((x) => x != null && String(x).trim()).join(' | ');
  for (const { unit, lesson } of M.allLessons(course)) for (const q of lesson.questions) {
    const txt = (ids, list) => list.filter((x) => ids.includes(x.id)).map((x) => x.text);
    let ans = '', other = '', prompt = q.prompt || '';
    switch (q.type) {
      case 'choice': case 'multi': ans = J(txt(q.answer, q.choices)); other = J(q.choices.filter((c) => !q.answer.includes(c.id)).map((c) => c.text)); break;
      case 'truefalse': ans = q.answer ? 'True' : 'False'; break;
      case 'type': ans = J(q.answers); break;
      case 'number': ans = fmtNumber(q.answer); other = J([q.tolerance ? `± ${q.tolerance}` : '', q.unit ? `unit ${q.unit}` : '']); break;
      case 'match': ans = J(q.pairs.map((p) => `${p.left} = ${p.right}`)); break;
      case 'order': ans = J(q.items.map((x) => x.text)); break;
      case 'words': ans = q.answer; other = J(q.extra || []); break;
      case 'blanks': prompt = q.text; other = q.prompt || ''; break;
      case 'sort': ans = J(q.groups.map((g) => `${g.name}: ${g.items.map((x) => x.text).join(', ')}`)); break;
      case 'flashcard': ans = q.back; break;
      case 'open': ans = q.sample || ''; break;
      case 'speak': ans = q.answer; break;
      default: skipped++; continue;
    }
    rows.push([unit.title, lesson.title, q.type, prompt, ans, other, q.explain || '', q.hint || '']);
  }
  return { text: '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), skipped };
}
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false; const s = String(text).replace(/^\uFEFF/, '');
  const first = s.split('\n')[0]; const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && cell === '') { q = true; continue; }
    if (ch === sep) { row.push(cell); cell = ''; continue; }
    if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim())).map((r) => r.map((x) => x.replace(/^'(?=[=+\-@])/, '')));
}
/** Rows in the CSV layout above → a course. Returns null if the header is not that layout. */
export function fromCSV(text, title = 'Imported questions') {
  const rows = parseCSV(text); if (rows.length < 2) return null;
  const head = rows[0].map((x) => x.trim().toLowerCase()); const col = (n) => head.indexOf(n);
  if (col('type') < 0 || col('question') < 0) return null;
  const S = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
  const L = (s) => s.split('|').map((x) => x.trim()).filter(Boolean);
  const c = M.newCourse(title); const units = new Map();
  for (const r of rows.slice(1)) {
    const type = S(r, 'type').toLowerCase(), prompt = S(r, 'question'), ans = S(r, 'answer'), other = S(r, 'other options'); let o = null;
    switch (type) {
      case 'choice': o = { type, prompt, answer: L(ans)[0], wrong: L(other) }; break;
      case 'multi': o = { type, prompt, answers: L(ans), wrong: L(other) }; break;
      case 'truefalse': case 'true/false': case 'tf': o = { type: 'truefalse', prompt, answer: /^(t|true|yes|y|1)$/i.test(ans) }; break;
      case 'type': case 'short': o = { type: 'type', prompt, answers: L(ans) }; break;
      case 'number': { const tol = other.match(/±\s*([\d.,]+)/)?.[1]; const unit = other.match(/unit\s+([^|]+)/i)?.[1]; o = { type, prompt, answer: +ans.replace(',', '.'), tolerance: tol ? +tol.replace(',', '.') : 0, unit: unit?.trim() || '' }; break; }
      case 'match': o = { type, prompt, pairs: L(ans).map((x) => x.split(/\s*=\s*|\s*->\s*/)).filter((p) => p.length >= 2) }; break;
      case 'order': o = { type, prompt, items: L(ans) }; break;
      case 'words': o = { type, prompt, answer: ans, extra: L(other) }; break;
      case 'blanks': o = { type, text: prompt, prompt: other }; break;
      case 'sort': o = { type, prompt, groups: Object.fromEntries(L(ans).map((g) => { const [n, ...rest] = g.split(':'); return [n.trim(), rest.join(':').split(',').map((x) => x.trim()).filter(Boolean)]; })) }; break;
      case 'flashcard': case 'card': o = { type: 'flashcard', front: prompt, back: ans }; break;
      case 'open': o = { type, prompt, sample: ans }; break;
      case 'speak': o = { type, prompt, answer: ans }; break;
    }
    if (o) { o.explain = S(r, 'explanation') || undefined; o.hint = S(r, 'hint') || undefined; }
    const q = o && fromCompact(o); if (!q) continue;
    const un = S(r, 'unit') || 'Unit 1', ln = S(r, 'lesson') || 'Lesson 1';
    if (!units.has(un)) units.set(un, new Map()); const ls = units.get(un); if (!ls.has(ln)) ls.set(ln, []); ls.get(ln).push(q);
  }
  if (!units.size) throw new Error('No questions could be read from the spreadsheet.');
  c.units = [...units].map(([un, ls]) => ({ ...M.newUnit(un.slice(0, 140)), lessons: [...ls].map(([ln, qs]) => { const l = M.newLesson(ln.slice(0, 140)); l.questions = qs; return l; }) }));
  return c;
}

/* ============================== QTI 1.2 ============================== */
function qtiItem(q, n) {
  const meta = (type, pts = q.points ?? 1) => `<itemmetadata><qtimetadata><qtimetadatafield><fieldlabel>question_type</fieldlabel><fieldentry>${type}</fieldentry></qtimetadatafield><qtimetadatafield><fieldlabel>points_possible</fieldlabel><fieldentry>${pts}</fieldentry></qtimetadatafield></qtimetadata></itemmetadata>`;
  const mat = (t) => `<material><mattext texttype="text/plain">${xml(t)}</mattext></material>`;
  const dec = '<outcomes><decvar maxvalue="100" minvalue="0" varname="SCORE" vartype="Decimal"/></outcomes>';
  const fb = q.explain ? `<itemfeedback ident="general_fb"><flow_mat><material><mattext texttype="text/plain">${xml(q.explain)}</mattext></material></flow_mat></itemfeedback>` : '';
  const fbRef = q.explain ? '<displayfeedback feedbacktype="Response" linkrefid="general_fb"/>' : '';
  const id = `q${n}`; const head = (type) => `<item ident="${id}" title="${xml(`Question ${n}`)}">${meta(type)}`;
  switch (q.type) {
    case 'choice': case 'truefalse': {
      const opts = q.type === 'truefalse' ? [{ id: 't', text: 'True' }, { id: 'f', text: 'False' }] : q.choices; const right = q.type === 'truefalse' ? (q.answer ? 't' : 'f') : q.answer[0];
      return `${head(q.type === 'truefalse' ? 'true_false_question' : 'multiple_choice_question')}<presentation>${mat(q.prompt)}<response_lid ident="response1" rcardinality="Single"><render_choice>${opts.map((o) => `<response_label ident="${xml(o.id)}">${mat(o.text)}</response_label>`).join('')}</render_choice></response_lid></presentation><resprocessing>${dec}<respcondition continue="No"><conditionvar><varequal respident="response1">${xml(right)}</varequal></conditionvar><setvar action="Set" varname="SCORE">100</setvar>${fbRef}</respcondition></resprocessing>${fb}</item>`;
    }
    case 'multi':
      return `${head('multiple_answers_question')}<presentation>${mat(q.prompt)}<response_lid ident="response1" rcardinality="Multiple"><render_choice>${q.choices.map((o) => `<response_label ident="${xml(o.id)}">${mat(o.text)}</response_label>`).join('')}</render_choice></response_lid></presentation><resprocessing>${dec}<respcondition continue="No"><conditionvar><and>${q.choices.map((o) => (q.answer.includes(o.id) ? `<varequal respident="response1">${xml(o.id)}</varequal>` : `<not><varequal respident="response1">${xml(o.id)}</varequal></not>`)).join('')}</and></conditionvar><setvar action="Set" varname="SCORE">100</setvar>${fbRef}</respcondition></resprocessing>${fb}</item>`;
    case 'type': case 'words': case 'flashcard': case 'speak': {
      const answers = q.type === 'type' ? q.answers : q.type === 'words' ? [q.answer, ...(q.alts || [])] : q.type === 'flashcard' ? [q.back] : [q.answer];
      return `${head('short_answer_question')}<presentation>${mat(q.type === 'flashcard' ? q.prompt : q.prompt)}<response_str ident="response1" rcardinality="Single"><render_fib><response_label ident="answer1" rshuffle="No"/></render_fib></response_str></presentation><resprocessing>${dec}<respcondition continue="No"><conditionvar>${answers.filter(Boolean).map((a) => `<varequal respident="response1">${xml(a)}</varequal>`).join('')}</conditionvar><setvar action="Set" varname="SCORE">100</setvar>${fbRef}</respcondition></resprocessing>${fb}</item>`;
    }
    case 'number': {
      const tol = Math.abs(+q.tolerance || 0), a = +q.answer;
      return `${head('numerical_question')}<presentation>${mat(q.prompt + (q.unit ? ` (${q.unit})` : ''))}<response_str ident="response1" rcardinality="Single"><render_fib fibtype="Decimal"><response_label ident="answer1"/></render_fib></response_str></presentation><resprocessing>${dec}<respcondition continue="No"><conditionvar><or><varequal respident="response1">${a}</varequal><and><vargte respident="response1">${a - tol}</vargte><varlte respident="response1">${a + tol}</varlte></and></or></conditionvar><setvar action="Set" varname="SCORE">100</setvar>${fbRef}</respcondition></resprocessing>${fb}</item>`;
    }
    case 'match': {
      const share = (100 / q.pairs.length).toFixed(2);
      return `${head('matching_question')}<presentation>${mat(q.prompt)}${q.pairs.map((p) => `<response_lid ident="response_${xml(p.id)}">${mat(p.left)}<render_choice>${q.pairs.map((r) => `<response_label ident="m_${xml(r.id)}">${mat(r.right)}</response_label>`).join('')}</render_choice></response_lid>`).join('')}</presentation><resprocessing>${dec}${q.pairs.map((p) => `<respcondition><conditionvar><varequal respident="response_${xml(p.id)}">m_${xml(p.id)}</varequal></conditionvar><setvar varname="SCORE" action="Add">${share}</setvar></respcondition>`).join('')}</resprocessing>${fb}</item>`;
    }
    case 'blanks': {
      const parts = parseBlanks(q.text); let k = 0; const blanks = [];
      const text = parts.map((p) => { if (!p.answers) return p.text; k++; blanks.push({ id: `b${k}`, answers: p.answers }); return `[b${k}]`; }).join('');
      const share = (100 / Math.max(1, blanks.length)).toFixed(2);
      return `${head('fill_in_multiple_blanks_question')}<presentation>${mat(`${q.prompt ? q.prompt + '\n' : ''}${text}`)}${blanks.map((b) => `<response_lid ident="response_${b.id}"><material><mattext>${b.id}</mattext></material><render_choice>${b.answers.map((a, i) => `<response_label ident="${b.id}_${i}"><material><mattext texttype="text/plain">${xml(a)}</mattext></material></response_label>`).join('')}</render_choice></response_lid>`).join('')}</presentation><resprocessing>${dec}${blanks.map((b) => `<respcondition><conditionvar>${b.answers.map((_, i) => `<varequal respident="response_${b.id}">${b.id}_${i}</varequal>`).join('')}</conditionvar><setvar varname="SCORE" action="Add">${share}</setvar></respcondition>`).join('')}</resprocessing>${fb}</item>`;
    }
    case 'open':
      return `${head('essay_question')}<presentation>${mat(q.prompt)}<response_str ident="response1" rcardinality="Single"><render_fib><response_label ident="answer1" rshuffle="No"/></render_fib></response_str></presentation><resprocessing>${dec}<respcondition continue="No"><conditionvar><other/></conditionvar></respcondition></resprocessing>${fb}</item>`;
  }
  return null;
}
async function qtiZip(course) {
  const files = []; const res = []; let skipped = 0, n = 0;
  M.allLessons(course).filter((x) => x.lesson.questions.length).forEach(({ lesson }, li) => {
    const aid = `assessment${li + 1}`; const items = [];
    for (const q of lesson.questions) { const it = qtiItem(q, ++n); if (it) items.push(it); else skipped++; }
    if (!items.length) return;
    files.push({ name: `${aid}/${aid}.xml`, data: `<?xml version="1.0" encoding="UTF-8"?>\n<questestinterop xmlns="http://www.imsglobal.org/xsd/ims_qtiasiv1p2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsglobal.org/xsd/ims_qtiasiv1p2 http://www.imsglobal.org/xsd/ims_qtiasiv1p2p1.xsd"><assessment ident="${aid}" title="${xml(lesson.title)}"><section ident="root_section">${items.join('')}</section></assessment></questestinterop>\n` });
    res.push(`<resource identifier="${aid}" type="imsqti_xmlv1p2"><file href="${aid}/${aid}.xml"/></resource>`);
  });
  if (!files.length) throw new Error('None of these questions can be written as QTI.');
  files.unshift({ name: 'imsmanifest.xml', data: `<?xml version="1.0" encoding="UTF-8"?>\n<manifest identifier="enterprise_learn_${String(course.id).replace(/[^\w]/g, '')}" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><metadata><schema>IMS Content</schema><schemaversion>1.1.3</schemaversion></metadata><organizations/><resources>${res.join('')}</resources></manifest>\n` });
  return { blob: await zip(files), skipped };
}

/* ============================== Exporting ============================== */
export async function exportCourse(kind, course, { project, platform }) {
  const name = safeName(course.title);
  const { toast } = await UI();
  const skippedNote = (n, what) => (n ? toast(`${plural(n, 'question')} could not be written as ${what} (that kind of question has no match there) and ${n === 1 ? 'was' : 'were'} left out.`, { kind: 'warn', ms: 7000 }) : null);
  if (kind === 'elearn') { await platform.download(await elearnFile(course, project), `${name}.elearn`); return; }
  if (kind === 'gift') { const { text, skipped } = toGIFT(course); await platform.download(new Blob([text], { type: 'text/plain' }), `${name}.gift`); skippedNote(skipped, 'GIFT'); return; }
  if (kind === 'csv') { const { text, skipped } = toCSV(course); await platform.download(new Blob([text], { type: 'text/csv' }), `${name}.csv`); skippedNote(skipped, 'CSV'); return; }
  if (kind === 'qti') { const { blob, skipped } = await qtiZip(course); await platform.download(blob, `${name} QTI.zip`); skippedNote(skipped, 'QTI'); return; }
  if (kind === 'html' || kind === 'scorm') return pageDialog(kind, course, { project, platform });
  throw new Error('unknown export: ' + kind);
}
async function pageDialog(kind, course, { project, platform }) {
  const { modal, toast, toggle } = await UI();
  const o = { inOrder: !!course.inOrder, results: true, passMark: 70 };
  const pass = h('input.ln-in.sm', { type: 'number', min: 0, max: 100, value: 70 }); pass.addEventListener('change', () => { o.passMark = Math.max(0, Math.min(100, Math.round(+pass.value || 0))); });
  modal({ title: kind === 'scorm' ? 'Package for a learning platform' : 'Share as a web page', icon: kind === 'scorm' ? 'package' : 'globe', width: 560,
    body: h('div.ln-set',
      h('p', kind === 'scorm' ? 'A SCORM 1.2 package (.zip) to upload to a school or company learning platform. Learners take the course there, and their score comes back to the platform.' : 'One file that works in any browser, even offline: put it on a website, a shared drive or a class page, or send it. Learners’ progress stays in their own browser.'),
      toggle({ label: 'Lessons open one after another', value: o.inOrder, onChange: (v) => { o.inOrder = v; } }),
      kind === 'html' ? toggle({ label: 'Learners can save a results file to send to you', value: o.results, onChange: (v) => { o.results = v; } }) : h('label.ln-row', h('span', 'Pass mark'), pass, h('span.ln-muted', '% across all lessons')),
      h('p.ln-help', 'The answers are inside the file so it works offline. They are scrambled, but a determined learner could find them. For tests that count, run a live class.')),
    actions: [{ label: 'Cancel' }, { label: kind === 'scorm' ? 'Save the package' : 'Save the web page', icon: 'download', primary: true, onClick: async () => {
      try {
        const html = await webPage(course, project, { mode: kind === 'scorm' ? 'scorm' : 'web', ...o });
        if (kind === 'scorm') await platform.download(await zip([{ name: 'imsmanifest.xml', data: scormManifest(course, o.passMark) }, { name: 'index.html', data: html }]), `${safeName(course.title)} SCORM.zip`);
        else await platform.download(new Blob([html], { type: 'text/html' }), `${safeName(course.title)}.html`);
      } catch (e) { toast('Could not make the file: ' + (e.message || e), { kind: 'error', ms: 7000 }); }
    } }] });
}
export { webPage, elearnFile, scormManifest, qtiZip };

/* ============================== Worksheets ============================== */
const WS_CSS = `@page{margin:15mm 14mm}*{box-sizing:border-box}body{font:11pt/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#111;margin:0}
h1{font-size:19pt;margin:0 0 2px}.sub{color:#555;margin:0 0 8px}.who{display:flex;gap:22px;margin:10px 0 16px}.who span{flex:1;border-bottom:1px solid #888;padding:14px 0 2px;color:#555;font-size:10pt}
h2{font-size:13pt;margin:16px 0 8px;padding-bottom:3px;border-bottom:2px solid var(--c)}.q{break-inside:avoid;margin:0 0 13px;display:flex;gap:8px}.qn{font-weight:700;min-width:22px}.qb{flex:1;min-width:0}
.ask{color:#555;font-size:9.5pt;margin-bottom:2px}.p{white-space:pre-wrap}.opt{margin:3px 0 0 4px;display:flex;gap:8px;align-items:flex-start}.dot{flex:none;width:12px;height:12px;border:1.3px solid #333;border-radius:50%;margin-top:3px}.sq{border-radius:2px}
.ln{border-bottom:1px solid #999;height:24px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:3px 28px;margin-top:4px}.box{display:inline-block;width:26px;height:20px;border:1.3px solid #333;border-radius:3px;vertical-align:middle;margin-right:6px}
.bank{border:1px dashed #888;border-radius:6px;padding:5px 9px;margin-top:5px;display:flex;flex-wrap:wrap;gap:4px 14px}.groups{display:grid;gap:8px;margin-top:5px}.groups div{border:1px solid #999;border-radius:6px;min-height:60px;padding:4px 8px;font-weight:600}
img{display:block;max-width:62%;max-height:170px;margin:5px 0}.key{break-before:page}.key ol{padding-left:22px}.key li{margin:2px 0}.mut{color:#666}`;
const wrap = (kids) => kids.filter(Boolean).join('');
function worksheetQuestion(q, n, rand, media, shuffleOpts) {
  const e = escapeHtml; const img = (ref) => { const u = media(ref); return u ? `<img src="${e(u)}" alt="">` : ''; };
  const prompt = q.prompt ? `<div class="p">${e(q.prompt)}</div>` : '';
  const ask = (t) => `<div class="ask">${e(t)}</div>`; let body = '', key = '';
  const order = (list) => (shuffleOpts ? shuffle(list, rand) : list);
  switch (q.type) {
    case 'choice': case 'multi': { const opts = order(q.choices); const letters = opts.map((_, i) => String.fromCharCode(65 + i));
      body = ask(q.type === 'multi' ? 'Tick every right answer.' : 'Choose one answer.') + prompt + img(q.image) + opts.map((c, i) => `<div class="opt"><span class="dot${q.type === 'multi' ? ' sq' : ''}"></span><span>${letters[i]}) ${e(c.text)}${c.image ? img(c.image) : ''}</span></div>`).join('');
      key = opts.map((c, i) => (q.answer.includes(c.id) ? `${letters[i]}) ${c.text}` : null)).filter(Boolean).join('; '); break; }
    case 'truefalse': body = ask('True or false? Circle one.') + prompt + img(q.image) + `<div class="opt"><span class="dot"></span>True <span style="width:24px"></span><span class="dot"></span>False</div>`; key = q.answer ? 'True' : 'False'; break;
    case 'match': { const rights = order(q.pairs); const L = rights.map((_, i) => String.fromCharCode(65 + i));
      body = ask('Write the letter of the matching answer in each box.') + prompt + `<div class="grid"><div>${q.pairs.map((p, i) => `<div class="opt"><span class="box"></span>${i + 1}. ${e(p.left)}</div>`).join('')}</div><div>${rights.map((p, i) => `<div class="opt">${L[i]}) ${e(p.right)}</div>`).join('')}</div></div>`;
      key = q.pairs.map((p, i) => `${i + 1}–${L[rights.indexOf(p)]}`).join(', '); break; }
    case 'type': body = ask('Write the answer.') + prompt + img(q.image) + '<div class="ln"></div>'; key = q.answers.filter(Boolean).join(' / '); break;
    case 'number': body = ask('Write the number.') + prompt + img(q.image) + `<div class="ln" style="width:45%"></div>${q.unit ? `<span class="mut">${e(q.unit)}</span>` : ''}`; key = `${q.text || fmtNumber(q.answer)}${q.unit ? ' ' + q.unit : ''}${q.tolerance ? ` (± ${fmtNumber(q.tolerance)})` : ''}`; break;
    case 'blanks': { const parts = parseBlanks(q.text); let k = 0; const blanks = parts.filter((p) => p.answers);
      body = ask(q.bank ? 'Fill in the gaps with words from the box.' : 'Fill in the gaps.') + prompt + `<div class="p">${parts.map((p) => (p.answers ? `<b>(${++k})</b> ________` : e(p.text))).join('')}</div>` + (q.bank ? `<div class="bank">${order([...blanks.map((b) => b.answers[0]), ...(q.extra || [])]).map((w) => `<span>${e(w)}</span>`).join('')}</div>` : '');
      key = blanks.map((b, i) => `(${i + 1}) ${b.answers[0]}`).join(', '); break; }
    case 'order': { const items = shuffle(q.items, rand); body = ask('Number them in the right order.') + prompt + items.map((it) => `<div class="opt"><span class="box"></span>${e(it.text)}</div>`).join(''); key = q.items.map((x) => x.text).join(' → '); break; }
    case 'words': { const tiles = shuffle([...tilesOf(q.answer), ...(q.extra || [])], rand); body = ask('Write the sentence using the words in the box.') + prompt + `<div class="bank">${tiles.map((w) => `<span>${e(w)}</span>`).join('')}</div><div class="ln"></div>`; key = q.answer; break; }
    case 'sort': { const items = shuffle(q.groups.flatMap((g) => g.items), rand); body = ask('Write each word in the right group.') + prompt + `<div class="bank">${items.map((x) => `<span>${e(x.text)}</span>`).join('')}</div><div class="groups" style="grid-template-columns:repeat(${Math.min(3, q.groups.length)},1fr)">${q.groups.map((g) => `<div>${e(g.name)}</div>`).join('')}</div>`; key = q.groups.map((g) => `${g.name}: ${g.items.map((x) => x.text).join(', ')}`).join('; '); break; }
    case 'flashcard': body = ask('Write what goes with this.') + prompt + img(q.image) + '<div class="ln"></div>'; key = q.back; break;
    case 'open': { const lines = Math.min(12, Math.max(3, Math.ceil((q.words || 40) / 12))); body = ask('Write your answer.') + prompt + img(q.image) + '<div class="ln"></div>'.repeat(lines); key = q.sample ? `A good answer: ${q.sample}` : '(your own answer)'; break; }
    case 'speak': body = ask('Say it out loud.') + prompt + `<div class="p"><b>${e(q.answer)}</b></div>`; key = q.answer; break;
    case 'hotspot': body = ask('Circle the right place on the picture.') + prompt + img(q.image); key = '(see the picture in the course)'; break;
    default: return null;
  }
  return { html: `<div class="q"><span class="qn">${n}.</span><div class="qb">${body}</div></div>`, key: key || expectedText(q) };
}
async function worksheetHTML(course, project, { lessonIds, answerKey = true, nameLine = true, shuffleOpts = true } = {}) {
  const c = await inlineMedia(course, project); const media = (ref) => (ref?.src && /^data:image\//.test(ref.src) ? ref.src : '');
  const rand = rng((Date.now() ^ 0x9e3779b9) >>> 0); const keys = []; const sections = [];
  for (const { lesson } of M.allLessons(c)) {
    if (lessonIds && !lessonIds.includes(lesson.id)) continue; if (!lesson.questions.length) continue;
    const out = []; const kk = []; let n = 0;
    for (const q of lesson.questions) { const r = worksheetQuestion(q, n + 1, rand, media, shuffleOpts); if (!r) continue; n++; out.push(r.html); kk.push(r.key); }
    if (!out.length) continue;
    sections.push(`<h2>${escapeHtml(lesson.title)}</h2>${out.join('')}`); keys.push(`<h2>${escapeHtml(lesson.title)}</h2><ol>${kk.map((k) => `<li>${escapeHtml(k)}</li>`).join('')}</ol>`);
  }
  if (!sections.length) throw new Error('There are no questions to print.');
  const col = M.safeColor(course.color, '#6366f1');
  return `<!DOCTYPE html><html lang="${escapeHtml(course.lang || 'en')}"><head><meta charset="utf-8"><title>${escapeHtml(course.title)}</title><style>:root{--c:${col}}${WS_CSS}</style></head><body>
<h1>${escapeHtml(course.title)}</h1>${course.desc ? `<p class="sub">${escapeHtml(course.desc)}</p>` : ''}${nameLine ? '<div class="who"><span>Name</span><span>Class</span><span>Date</span></div>' : ''}
${sections.join('')}${answerKey ? `<div class="key"><h1>Answer key</h1><p class="sub">${escapeHtml(course.title)}</p>${keys.join('')}</div>` : ''}
</body></html>`;
}
export async function worksheetDialog(course, { project, platform, lesson } = {}) {
  const { modal, toast, toggle } = await UI();
  const o = { all: !lesson, answerKey: true, nameLine: true, shuffleOpts: true };
  const withQ = M.allLessons(course).filter((x) => x.lesson.questions.length);
  const chosen = new Set(lesson ? [lesson.id] : withQ.map((x) => x.lesson.id));
  const list = h('div', { style: { maxHeight: '220px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' } }, ...withQ.map(({ unit, lesson: l }) => {
    const cb = h('input', { type: 'checkbox', checked: chosen.has(l.id) }); cb.addEventListener('change', () => { if (cb.checked) chosen.add(l.id); else chosen.delete(l.id); });
    return h('label.ln-row', cb, h('span', `${unit.title} › ${l.title}`), h('span.ln-muted', `(${l.questions.length})`));
  }));
  modal({ title: 'Print worksheets', icon: 'printer', width: 560, body: h('div.ln-set', h('div.ln-flabel', 'Lessons'), list,
    toggle({ label: 'Answer key on a separate page at the end', value: o.answerKey, onChange: (v) => { o.answerKey = v; } }),
    toggle({ label: 'Lines for name, class and date', value: o.nameLine, onChange: (v) => { o.nameLine = v; } }),
    toggle({ label: 'Shuffle the answers (a different order each time you print)', value: o.shuffleOpts, onChange: (v) => { o.shuffleOpts = v; } })),
  actions: [{ label: 'Cancel' }, { label: 'Save as PDF', icon: 'printer', primary: true, onClick: async () => {
    if (!chosen.size) { toast('Choose at least one lesson.'); return false; }
    try { const html = await worksheetHTML(course, project, { lessonIds: [...chosen], ...o }); await platform.savePDF(html, `${safeName(course.title)} worksheet.pdf`); }
    catch (e) { toast('Could not make the worksheet: ' + (e.message || e), { kind: 'error', ms: 6000 }); }
  } }] });
}
export { worksheetHTML };

/* ============================== Importing ============================== */
async function readCourseFile(j, project) {
  if (!j || j.format !== 'enterprise-learn' || !j.course) throw new Error('This is not an Enterprise Learn course file.');
  // pictures and sounds first, under new ids, so nothing already in the project is replaced
  const map = new Map();
  for (const [oldId, a] of Object.entries(j.assets || {}).slice(0, 2000)) {
    if (!a || typeof a.data !== 'string' || a.data.length > MAX_ASSET * 1.4) continue;
    const m = a.data.match(/^data:([\w/+.-]+);base64,/); if (!m || !(IMG_MIME.test(m[1]) || AUDIO_MIME.test(m[1]))) continue;
    const blob = dataURLToBlob(a.data); if (!blob || blob.size > MAX_ASSET) continue;
    const rec = await project.assets.add(blob, { name: String(a.name || 'media').slice(0, 120), type: IMG_MIME.test(m[1]) ? 'image' : 'audio', internal: true, meta: { app: 'learn' } });
    map.set(oldId, rec.id);
  }
  const raw = JSON.parse(JSON.stringify(j.course));
  const remap = (o, k) => { const r = o?.[k]; if (r && typeof r === 'object' && r.asset) { if (map.has(r.asset)) o[k] = { asset: map.get(r.asset) }; else delete o[k]; } };
  for (const u of Array.isArray(raw.units) ? raw.units : []) for (const l of Array.isArray(u?.lessons) ? u.lessons : []) for (const q of Array.isArray(l?.questions) ? l.questions : []) {
    if (!q || typeof q !== 'object') continue; remap(q, 'image'); remap(q, 'audio'); remap(q, 'backImage');
    (Array.isArray(q.choices) ? q.choices : []).forEach((c) => remap(c, 'image')); (Array.isArray(q.pairs) ? q.pairs : []).forEach((p) => remap(p, 'image'));
  }
  const c = M.cleanCourse(raw); if (!c) throw new Error('The course in this file could not be read.');
  return c;
}
function readResults(j) {
  if (!j || j.format !== 'enterprise-learn-result' || !Array.isArray(j.runs)) throw new Error('This is not an Enterprise Learn results file.');
  const name = String(j.student || 'Learner').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || 'Learner';
  const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
  return j.runs.slice(-300).filter((r) => r && typeof r === 'object').map((r) => {
    const answers = (Array.isArray(r.answers) ? r.answers : []).slice(0, 500).map((a) => ({ qid: String(a?.qid || '').slice(0, 40), correct: a?.correct == null ? null : !!a.correct, score: num(a?.score, 0, 1, a?.correct ? 1 : 0), given: String(a?.given ?? '').slice(0, 2000), ...(a?.open && a?.correct == null ? { pending: true } : {}) })).filter((a) => a.qid);
    const when = num(r.when, 0, Date.now() + 864e5, Date.now());
    return { courseId: String(j.courseId || '').slice(0, 40), courseTitle: String(j.courseTitle || '').slice(0, 140), lessonId: String(r.lessonId || '').slice(0, 40), lessonTitle: String(r.lessonTitle || '').slice(0, 140), when,
      student: { name, when, percent: Math.round(num(r.percent, 0, 100)), right: Math.round(num(r.right, 0, 1e4)), counted: Math.round(num(r.counted, 0, 1e4)), ms: Math.round(num(r.ms, 0, 864e5)), answers } };
  });
}
/** Any file Learn can open → {kind:'course', course} | {kind:'results', list} | {kind:'text', text, name}. */
export async function importAny(file, { project }) {
  if (file.size > 300e6) throw new Error('The file is too big.');
  const name = String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 140); const ext = (String(file.name).match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  const text = await file.text();
  if (ext === 'elearn' || ext === 'json' || ext === 'elresult') {
    let j; try { j = JSON.parse(text); } catch { throw new Error('The file is damaged or not a Learn file.'); }
    if (j?.format === 'enterprise-learn-result') return { kind: 'results', list: readResults(j) };
    return { kind: 'course', course: await readCourseFile(j, project) };
  }
  if (ext === 'gift') return { kind: 'course', course: fromGIFT(text, name || 'Imported questions') };
  if (ext === 'csv' || ext === 'tsv') { const c = fromCSV(text, name || 'Imported questions'); if (c) return { kind: 'course', course: c }; return { kind: 'text', text, name }; }
  if (/\{\s*(=|~|T\b|F\b|TRUE|FALSE|#)/.test(text) && /\}/.test(text) && !readPairs(text).length) { try { return { kind: 'course', course: fromGIFT(text, name) }; } catch { /* not GIFT after all */ } }
  return { kind: 'text', text, name };
}
export { readCourseFile, readResults, TYPES };
