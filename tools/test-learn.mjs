// Tests Enterprise Learn:
//  1. answer checking for every kind of question, the course model, the question makers (word lists, notes, math and
//     reading AI replies), the sample courses, progress (XP, streaks, stars, spaced review) and the sharing formats
//     (GIFT, CSV, QTI, the course file, results files and the web page's code), the live class server and QR codes,
//  2. the app in the real suite window (needs Playwright): sample courses, playing lessons and earning XP, the editor
//     with undo, the makers, every export (the web page is played in a browser and its results file read back),
//     results, live classes (learners join in other browser windows, at their own pace or together), the AI tools,
//     sending documents, sheets, slides and PDFs to Learn from the other apps, and reopening after a restart.
// Run: npm run test:learn            (add --no-ui to skip the browser part, --shots to save screenshots)
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as Q from '../src/apps/learn/quiz.js';
import * as M from '../src/apps/learn/model.js';
import * as K from '../src/apps/learn/make.js';
import * as P from '../src/apps/learn/progress.js';
import * as X from '../src/apps/learn/export.js';
import { SAMPLES } from '../src/apps/learn/samples.js';
import { unzip, zipText } from '../src/core/zip.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1500)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const errorsOf = (q) => Q.problems(q).filter((p) => p.level === 'error');
/** The right response to a question, as the player would send it. */
const rightResponse = (q) => {
  switch (q.type) {
    case 'choice': return q.answer[0]; case 'multi': return q.answer; case 'truefalse': return q.answer;
    case 'match': return Object.fromEntries(q.pairs.map((p) => [p.id, p.right])); case 'type': return q.answers[0];
    case 'blanks': return Q.blanksOf(q.text).map((b) => b.answers[0]); case 'order': return q.items.map((x) => x.id);
    case 'words': return Q.tilesOf(q.answer); case 'number': return q.text || String(q.answer);
    case 'sort': return Object.fromEntries(q.groups.flatMap((g) => g.items.map((x) => [x.id, g.id])));
    case 'hotspot': { const t = q.targets[0]; return { x: t.x + t.w / 2, y: t.y + t.h / 2 }; }
    case 'flashcard': return 'knew'; case 'open': return { text: 'x', self: true }; case 'speak': return { self: true };
  }
  return null;
};

/* ---------- 1. Answer checking ---------- */
{
  const m = (g, a, o) => Q.matchText(g, a, o);
  ok(m('paris', ['Paris']).ok && !m('paris', ['Paris']).note && m('  Paris!! ', ['Paris']).ok, 'typed answers ignore capitals, spaces and punctuation');
  ok(m('Pairs', ['Paris']).note === 'typo' && m('Parris', ['Paris']).note === 'typo' && !m('Rome', ['Paris']).ok, 'a small typo is accepted (and pointed out), a wrong answer is not');
  ok(m('cafe', ['café']).ok && m('cafe', ['café']).note === 'accents' && !m('cafe', ['café'], { accents: true }).ok && m('Strasse', ['Straße']).note === 'accents', 'missing accents are accepted unless accents matter');
  ok(!m('1985', ['1984']).ok && !m('cat', ['car']).ok, 'digits and very short words are never “typos”');
  ok(m('the pacific ocean', ['Pacific Ocean']).ok && m('seven', ['7']).ok && m('twenty one', ['21']).ok && m("dont", ["don't"]).ok, 'articles, number words and apostrophes are understood');
  ok(!m('Pairs', ['Paris'], { exact: true }).ok && m('co', ['Co'], { keepCase: true }).note === 'case' && !m('co', ['Co'], { keepCase: true }).ok, 'exact spelling and capital letters can be required');
  ok(m('हिंदी', ['हिंदी']).ok && !m('हिद', ['हिंदी'], { exact: true }).ok, 'marks in other scripts are kept');
  const nums = [['42', 42], ['42 cm', 42], ['1,234.5', 1234.5], ['1.234,5', 1234.5], ['12,5', 12.5], ['1,000', 1000], ['1 234', 1234], ['3/4', 0.75], ['-3/4', -0.75], ['1 1/2', 1.5], ['50%', 50], ['.5', 0.5]];
  const badNums = nums.filter(([a, b]) => !near(Q.parseNumber(a), b)).map(([a]) => [a, Q.parseNumber(a)]);
  ok(!badNums.length && Number.isNaN(Q.parseNumber('abc')) && Number.isNaN(Q.parseNumber('1.5.3')), 'numbers are read in every common way of writing them', badNums);
  ok(Q.fmtNumber(0.1 + 0.2) === '0.3', 'numbers are shown without rounding noise');

  const ch = M.newQuestion('choice', { prompt: 'Capital of France?' }); ch.choices.forEach((c, i) => { c.text = ['Paris', 'Rome', 'Berlin', 'Madrid'][i]; }); ch.answer = [ch.choices[0].id];
  ok(Q.check(ch, ch.choices[0].id).correct && !Q.check(ch, ch.choices[1].id).correct && Q.check(ch, ch.choices[1].id).reveal.answer[0] === ch.choices[0].id, 'multiple choice: right, wrong, and the right one is shown');
  const mu = M.newQuestion('multi', { prompt: 'Primes' }); mu.choices.forEach((c, i) => { c.text = ['2', '3', '4', '5'][i]; }); mu.answer = [mu.choices[0].id, mu.choices[1].id, mu.choices[3].id];
  ok(Q.check(mu, mu.answer).correct && near(Q.check(mu, [mu.choices[0].id, mu.choices[2].id]).score, 0) && near(Q.check(mu, [mu.choices[0].id, mu.choices[1].id]).score, 2 / 3), 'several answers: part marks, and a wrong pick cancels a right one');
  const tf = M.newQuestion('truefalse', { prompt: 'Sky is blue', answer: true });
  ok(Q.check(tf, true).correct && !Q.check(tf, false).correct && Q.check(tf, 'true').correct, 'true or false');
  const ma = M.newQuestion('match', { prompt: 'Match', pairs: [{ id: 'p1', left: 'dog', right: 'perro' }, { id: 'p2', left: 'cat', right: 'gato' }, { id: 'p3', left: 'house', right: 'casa' }] });
  const mp = Q.check(ma, { p1: 'gato', p2: 'perro', p3: 'casa' });
  ok(Q.check(ma, { p1: 'perro', p2: 'gato', p3: 'casa' }).correct && !mp.correct && near(mp.score, 1 / 3) && mp.note === 'partly', 'matching pairs, with part marks');
  const ty = M.newQuestion('type', { prompt: 'Largest planet?', answers: ['Jupiter'] });
  ok(Q.check(ty, 'jupiter').correct && Q.check(ty, 'Jupter').note === 'typo', 'typing the answer');
  const bl = M.newQuestion('blanks', { text: 'The [cat|kitty] sat on the [mat].' });
  ok(Q.check(bl, ['kitty', 'mat']).correct && Q.check(bl, ['dog', 'mat']).score === 0.5 && Q.blanksOf('No blanks here').length === 0, 'fill in the blanks, with other right words');
  const or = M.newQuestion('order', { prompt: 'Order', items: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }, { id: 'c', text: '3' }] });
  ok(Q.check(or, ['a', 'b', 'c']).correct && !Q.check(or, ['b', 'a', 'c']).correct, 'putting things in order');
  const wo = M.newQuestion('words', { prompt: 'Translate: I eat apples', answer: 'Yo como manzanas.', alts: ['Como manzanas'] });
  ok(Q.check(wo, ['Yo', 'como', 'manzanas.']).correct && Q.check(wo, 'como manzanas').correct && !Q.check(wo, ['manzanas', 'como']).correct, 'building a sentence from word tiles, with other right sentences');
  const nu = M.newQuestion('number', { prompt: 'pi', answer: 3.14, tolerance: 0.01 }); const nu2 = M.newQuestion('number', { prompt: 'half', answer: 0.5 });
  ok(Q.check(nu, '3,14').correct && Q.check(nu, '3.15').correct && !Q.check(nu, '3.2').correct && Q.check(nu2, '1/2').correct, 'numbers, with a margin and fractions');
  const so = M.newQuestion('sort', { prompt: 'Sort', groups: [{ id: 'g1', name: 'Noun', items: [{ id: 'i1', text: 'dog' }] }, { id: 'g2', name: 'Verb', items: [{ id: 'i2', text: 'run' }] }] });
  ok(Q.check(so, { i1: 'g1', i2: 'g2' }).correct && Q.check(so, { i1: 'g2', i2: 'g2' }).score === 0.5, 'sorting into groups');
  const ho = M.newQuestion('hotspot', { prompt: 'Find', image: { src: 'data:image/png;base64,xx' }, targets: [{ x: 0.2, y: 0.2, w: 0.1, h: 0.1 }] });
  ok(Q.check(ho, { x: 0.25, y: 0.25 }).correct && !Q.check(ho, { x: 0.5, y: 0.5 }).correct, 'finding a place on a picture');
  const sp = M.newQuestion('speak', { prompt: 'Say', answer: 'Buenos días, señora' });
  ok(Q.check(sp, 'buenos dias senora').correct && Q.check(sp, 'buenos dias señor').correct && !Q.check(sp, 'hola').correct, 'speaking: what was heard is compared kindly');
  const op = M.newQuestion('open', { prompt: 'Why?', sample: 'Because' });
  ok(Q.check(op, 'x').correct === null && Q.check(op, { text: 'x', self: true }).correct === true, 'open answers wait for a mark');
  ok(errorsOf(M.newQuestion('choice')).length > 0 && [ch, tf, ma, bl, or, wo, nu, so, ho, sp].every(Q.playable), 'unfinished questions are flagged; finished ones can be played');
  const pq = Q.publicQuestion(ch), pm = Q.publicQuestion(ma), pw = Q.publicQuestion(wo), pb = Q.publicQuestion(bl);
  ok(!('answer' in pq) && pq.choices.length === 4 && pm.rights.length === 3 && !pm.pairs[0].right && pw.tiles.length === 3 && !pw.answer && !JSON.stringify(pb).includes('kitty'), 'questions sent to a live class carry no answers');
  const c2 = M.convertQuestion(ty, 'choice'), c3 = M.convertQuestion(ch, 'type'), c4 = M.convertQuestion(so, 'match');
  ok(c2.choices[0].text === 'Jupiter' && c2.answer[0] === c2.choices[0].id && c3.answers[0] === 'Paris' && c4.pairs.length === 2, 'a question can change to another kind and keep its answers');
  const cc = M.cleanCourse({ title: 'T', units: [{ title: 'U', lessons: [{ title: 'L', questions: [{ type: 'choice', prompt: '<b>x</b>', choices: ['a', 'b'], answer: [] }, { type: 'nope' }, { type: 'truefalse', prompt: 'p', answer: 'true' }] }] }] });
  ok(cc.units[0].lessons[0].questions.length === 2 && cc.units[0].lessons[0].questions[1].answer === true, 'a course from a file is cleaned up (unknown kinds dropped, values fixed)');
  const chk = M.checkLesson({ settings: { shuffleChoices: false }, questions: [ch, M.cloneQuestion(ch), M.cloneQuestion(ch), M.cloneQuestion(ch)] });
  ok(chk.some((x) => /usually choice A/.test(x.text)) && chk.some((x) => /are the same/.test(x.text)), 'the lesson check spots repeats and answers that are always in the same place', chk);
}

/* ---------- 2. Question makers ---------- */
{
  const rand = Q.rng(5);
  const pairs = K.readPairs('Word - Meaning\ndog - perro\ncat - gato\nhouse - casa\nwater - agua\nbread - pan\napple - manzana');
  ok(pairs.length === 6 && pairs[0].a === 'dog' && pairs[0].b === 'perro', 'a word list is read (and its header skipped)', pairs[0]);
  ok(K.readPairs('France: Paris\nSpain: Madrid\nItaly: Rome').length === 3 && K.readPairs('a\tb\nc\td').length === 2 && K.readPairs('"term","def, with comma"\n"x","y"')[0].b === 'def, with comma' && K.readPairs('just some text\nwith no pairs at all').length === 0,
    'pairs with colons, tabs and quoted commas are read; plain prose is not taken for pairs');
  const qs = K.fromPairs(pairs, { kinds: ['choice', 'reverse', 'match', 'type', 'truefalse', 'cards', 'listen'], rand });
  ok(!qs.filter((q) => errorsOf(q).length).length && qs.some((q) => q.type === 'match'), 'every question made from a word list can be played');
  const choice = qs.find((q) => q.type === 'choice');
  ok(choice.choices.length === 4 && new Set(choice.choices.map((c) => c.text)).size === 4, 'wrong answers come from the rest of the list and are all different');
  const L = K.lessonsFromPairs([...pairs, ...pairs.map((p) => ({ a: p.a + '2', b: p.b + '2' }))], { per: 5, kinds: ['choice'] });
  ok(L.length === 3 && L[0].questions.length === 5, 'a long list is split into lessons', L.map((l) => l.questions.length));
  const notes = 'The Moon orbits the Earth about every 27 days. Neil Armstrong walked on the Moon in 1969.\nJupiter is the largest planet in the Solar System. Mars is often called the Red Planet because of iron oxide.\nQ: What is the closest star to Earth?\nA: The Sun\nQ: Which planet has the most famous rings?\nA: Saturn';
  const nq = K.fromNotes(notes, { count: 10, rand });
  ok(nq.some((q) => q.type === 'type' && q.answers[0] === 'The Sun') && nq.some((q) => q.type === 'blanks' || q.type === 'truefalse') && !nq.filter((q) => errorsOf(q).length).length, 'notes become questions (Q:/A: lines and key words), all playable', nq.map((q) => q.type));
  const mathBad = [];
  for (const set of K.MATH_SETS) {
    const qs2 = K.mathSet(set.id, { count: 8, rand, style: 'mixed', max: set.id === 'time' ? 60 : 20 });
    if (qs2.length < 6) mathBad.push(`${set.id}: only ${qs2.length}`);
    for (const q of qs2) { if (errorsOf(q).length) mathBad.push(`${set.id}: ${q.prompt} ${JSON.stringify(errorsOf(q))}`); else if (Q.check(q, rightResponse(q)).correct !== true) mathBad.push(`${set.id}: ${q.prompt} → ${Q.expectedText(q)}`); }
  }
  ok(!mathBad.length, `math practice: all ${K.MATH_SETS.length} kinds make playable questions whose answers check as right`, mathBad);
  ok(K.mathSet('times', { count: 5, rand, style: 'type', tables: [7] }).every((q) => /^7 ×/.test(q.prompt) && q.answer % 7 === 0) && K.clockSVG(3, 15).startsWith('data:image/svg+xml;base64,'), 'chosen times tables are kept to; clocks are drawn');
  const reply = 'Sure! ```json\n{"questions":[{"type":"choice","prompt":"Largest planet?","answer":"Jupiter","wrong":["Mars","Venus","Earth"],"explain":"It is huge."},{"type":"truefalse","prompt":"The Sun is a star.","answer":"true"},{"type":"match","pairs":[["dog","perro"],["cat","gato"]]},{"type":"blanks","text":"Water boils at [100] degrees."},{"type":"choice","prompt":"Broken"},{"type":"wat"}]}\n```';
  const rq = K.readQuestions(reply);
  ok(rq.length === 4 && rq.every((q) => q.ai === true) && Q.check(rq[0], rq[0].answer[0]).correct && rq.find((q) => q.type === 'truefalse').answer === true, 'an AI reply is read: good questions kept and marked to check, broken ones dropped', rq.map((q) => q.type));
  const byIndex = K.readQuestions('[{"type":"choice","prompt":"Q?","choices":["A1","B1","C1"],"answer":1}]')[0];
  const byLetter = K.readQuestions('[{"type":"choice","prompt":"Q?","choices":["A1","B1","C1"],"answer":"B"}]')[0];
  ok(byIndex?.choices.find((c) => byIndex.answer.includes(c.id))?.text === 'B1' && byLetter?.choices.find((c) => byLetter.answer.includes(c.id))?.text === 'B1' && K.readQuestions('{questions: [{type: "truefalse", prompt: "x is y", answer: false,}]}').length === 1, 'answers given as a number, a letter or in loose JSON are understood');
  const o = K.readOutline('{"title":"Space","desc":"d","subject":"science","units":[{"title":"U1","lessons":[{"title":"L1","focus":"f"},"L2"]}]}');
  ok(o && o.units[0].lessons.length === 2 && o.subject === 'science' && K.readList('["a","b","a"]').length === 2 && K.readMark('{"score":0.8,"comment":"good"}').score === 0.8, 'course plans, lists and marks from AI are read');
}

/* ---------- 3. Sample courses ---------- */
for (const s of SAMPLES) {
  const c = s.build(); const st = M.courseStats(c); const bad = [];
  for (const u of c.units) for (const l of u.lessons) {
    for (const x of M.checkLesson(l).filter((x) => x.level !== 'tip')) bad.push(`${l.title}: ${x.text}`);
    for (const q of l.questions) {
      if (errorsOf(q).length) bad.push(`${q.prompt}: ${JSON.stringify(errorsOf(q))}`);
      const r = Q.check(q, rightResponse(q), { lang: c.target || c.lang }); if (r.correct !== true) bad.push(`${l.title}: ${q.type} ${q.prompt || q.text}`);
    }
  }
  const again = M.cleanCourse(JSON.parse(JSON.stringify(c)));
  ok(st.questions >= 20 && !bad.length && M.courseStats(again).questions === st.questions, `sample “${s.title}”: ${st.lessons} lessons, ${st.questions} questions, every right answer checks as right`, bad.slice(0, 6));
}

/* ---------- 4. Progress ---------- */
{
  const p = P.newProgress(); const me = P.activeLearner(p); const day = 864e5; const t0 = new Date(2026, 5, 1, 10).getTime();
  ok(me.name === 'Me' && p.learners.length === 1, 'there is always someone learning (“Me” to start with)');
  const ans = (n, wrong = 0) => Array.from({ length: n }, (_, i) => ({ qid: 'q' + i, correct: true, firstTry: i >= wrong }));
  const r1 = P.recordRun(p, { lessonId: 'L1', mode: 'practice', answers: ans(5), now: t0 });
  ok(r1.xp === 5 * 10 + 15 && r1.stars === 3 && r1.perfect && r1.streak === 1, 'a perfect lesson: 10 XP a question, a 15 XP bonus, 3 stars, a 1-day streak', r1);
  const r2 = P.recordRun(p, { lessonId: 'L2', mode: 'practice', answers: ans(5, 2), now: t0 + day });
  ok(r2.xp === 3 * 10 + 2 * 5 && r2.stars === 1 && r2.streak === 2, 'mistakes put right later earn less, fewer stars; the next day makes a 2-day streak', r2);
  const rec = P.recordOf(p);
  ok(P.streakNow(rec, t0 + 2 * day) === 2 && P.streakNow(rec, t0 + 4 * day) === 0, 'the streak holds until a whole day is missed');
  P.recordRun(p, { lessonId: 'L3', mode: 'practice', answers: ans(3), now: t0 + 5 * day });
  ok(rec.streak.n === 1 && rec.streak.best === 2, 'after a missed day the streak starts again (the best is kept)');
  const course = { units: [{ lessons: [{ id: 'L1', questions: [{ id: 'q0', type: 'type' }, { id: 'q1', type: 'type' }] }, { id: 'LX', questions: [{ id: 'qx', type: 'type' }] }] }], inOrder: true };
  ok(P.dueQuestions(course, rec, t0 + 5 * day + day + 1).length >= 1 && P.dueQuestions(course, rec, t0).length === 0, 'answered questions come back for review when they are due');
  ok(P.lessonState(course, course.units[0].lessons[0], rec).state === 'done' && P.lessonState(course, course.units[0].lessons[1], rec).state === 'open' && P.continueLesson(course, rec).lesson.id === 'LX', 'the course map: done lessons, the next lesson to continue');
  const fresh = P.newProgress(); P.activeLearner(fresh);
  ok(P.lessonState(course, course.units[0].lessons[1], P.recordOf(fresh)).state === 'locked', 'when lessons open in order, a lesson waits for the one before it');
  const kid = P.addLearner(p, 'Sam'); p.active = kid.id;
  ok(P.recordOf(p).xp === 0 && P.activeLearner(p).name === 'Sam', 'each learner on the computer has their own progress');
  ok(P.milestones(rec).some((x) => x.done), 'milestones are earned');
}

/* ---------- 5. Sharing formats ---------- */
{
  const course = SAMPLES.find((s) => s.id === 'capitals').build(); const total = M.courseStats(course).questions;
  const gift = X.toGIFT(course); const back = X.fromGIFT(gift.text, 'Back');
  ok(M.courseStats(back).questions === total - gift.skipped && gift.skipped === 0 && /\$CATEGORY:/.test(gift.text), `GIFT: all ${total} questions are written and read back`, { skipped: gift.skipped, back: M.courseStats(back).questions });
  const g1 = M.allLessons(back)[0].lesson.questions.find((q) => q.type === 'choice'), o1 = M.allLessons(course)[0].lesson.questions.find((q) => q.type === 'choice');
  ok(g1 && o1 && g1.prompt === o1.prompt && Q.expectedText(g1) === Q.expectedText(o1), 'GIFT keeps the question and its right answer', { g1: g1?.prompt, o1: o1?.prompt });
  const esc = X.fromGIFT('::Odd:: What is 1 \\= 1 \\{really\\}? {=yes ~no #nope}', 'E');
  ok(M.allLessons(esc)[0].lesson.questions[0].prompt === 'What is 1 = 1 {really}?', 'GIFT escapes are read');
  const csv = X.toCSV(course); const fromCsv = X.fromCSV(csv.text.replace(/^\uFEFF/, ''), 'CSV');
  ok(fromCsv && M.courseStats(fromCsv).questions === total - csv.skipped && csv.skipped === 0, `CSV: all ${total} questions are written and read back`, { skipped: csv.skipped, back: fromCsv && M.courseStats(fromCsv).questions });
  ok(fromCsv.units.length === course.units.length && fromCsv.units[0].title === course.units[0].title, 'CSV keeps the units and lessons');
  const evil = M.newCourse('E'); evil.units[0].lessons[0].questions.push(M.newQuestion('type', { prompt: '=HYPERLINK("x")', answers: ['@SUM(1)'] }));
  ok(!/(^|,)[=@]/m.test(X.toCSV(evil).text.split('\n').slice(1).join('\n')), 'CSV cells that start like a formula are made safe for spreadsheets');
  const qti = await X.qtiZip(course); const files = await unzip(qti.blob); const names = [...files.keys()];
  const items = names.filter((n) => n.endsWith('.xml') && n !== 'imsmanifest.xml').map((n) => (zipText(files.get(n)).match(/<item /g) || []).length).reduce((a, b) => a + b, 0);
  ok(names.includes('imsmanifest.xml') && items === total - qti.skipped && qti.skipped === 0, 'QTI 1.2: a package with a manifest and every question', { names: names.slice(0, 4), items, skipped: qti.skipped });
  const manifest = X.scormManifest(course, 70);
  ok(/<schemaversion>1\.2<\/schemaversion>/.test(manifest) && /adlcp:masteryscore>70</.test(manifest) && /href="index.html"/.test(manifest), 'SCORM 1.2 manifest');

  // the web page's code: the quiz checker and the player as plain scripts
  const src = (f) => fs.readFileSync(new URL(`../src/apps/learn/${f}`, import.meta.url), 'utf8');
  let mods = null; try { mods = new Function(`const Q = ${X.asIIFE(src('quiz.js'))};\nconst PL = ${X.asIIFE(src('player.js'))};\nreturn { Q, PL };`)(); } catch (e) { mods = { error: e.message }; }
  ok(typeof mods?.Q?.check === 'function' && typeof mods?.PL?.createPlayer === 'function' && typeof mods?.PL?.PLAYER_CSS === 'string', 'the lesson player turns into one script for the web page', mods?.error);
  if (mods?.Q?.check) { const q = M.allLessons(course)[0].lesson.questions[0]; ok(mods.Q.check(q, rightResponse(q)).correct === true, 'the web page checks answers the same way'); }

  // results files from learners
  const lesson = M.allLessons(course)[0].lesson;
  const res = X.readResults({ format: 'enterprise-learn-result', v: 1, courseId: course.id, courseTitle: course.title, student: '<b>Ana</b>\u0007', runs: [{ lessonId: lesson.id, lessonTitle: lesson.title, when: Date.now(), percent: 250, right: 3, counted: 4, ms: 1000, answers: [{ qid: lesson.questions[0].id, correct: true, given: 'x'.repeat(5000), score: 7 }, { qid: '', correct: false }] }] });
  ok(res.length === 1 && res[0].student.name === '<b>Ana</b>' && res[0].student.percent === 100 && res[0].student.answers.length === 1 && res[0].student.answers[0].given.length === 2000 && res[0].student.answers[0].score === 1, 'results files are read with every value kept in range (names stay text)', res[0]?.student);
  let threw = false; try { X.readResults({ format: 'something else' }); } catch { threw = true; }
  ok(threw, 'a file that is not a results file is refused');
  const fake = { name: 'q.txt', size: 10, text: async () => 'dog - perro\ncat - gato\nhouse - casa' };
  const out = await X.importAny(fake, { project: null });
  ok(out.kind === 'text' && /perro/.test(out.text), 'a plain word list opens in the notes maker');
  const outG = await X.importAny({ name: 'quiz.gift', size: 100, text: async () => gift.text }, { project: null });
  ok(outG.kind === 'course' && M.courseStats(outG.course).questions === total, 'a .gift file opens as a course');
}

/* ---------- 6. Live classes: the class server and QR codes ---------- */
{
  const { qrMatrix } = await import('../src/core/qr.js');
  const sizes = [1, 20, 40, 60, 80, 100, 120, 150, 180, 213].map((n) => qrMatrix('x'.repeat(n)).length);
  const finder = (m, x0, y0) => [0, 1, 2, 3, 4, 5, 6].every((y) => [0, 1, 2, 3, 4, 5, 6].every((x) => m[y0 + y][x0 + x] === (Math.max(Math.abs(x - 3), Math.abs(y - 3)) !== 2)));
  const m = qrMatrix('http://192.168.1.20:7300/ABC234/'); const n = m.length;
  let threw = false; try { qrMatrix('x'.repeat(214)); } catch { threw = true; }
  ok(sizes.every((v, i) => i === 0 || v >= sizes[i - 1]) && sizes[0] === 21 && sizes[sizes.length - 1] === 57 && finder(m, 0, 0) && finder(m, n - 7, 0) && finder(m, 0, n - 7) && threw,
    'QR codes: the right size for the text, with the three corner patterns (checked against a decoder when written)', sizes);

  const { createClassroom } = await import('../server/classroom.js');
  const course = SAMPLES.find((x) => x.id === 'solar').build(); const lesson = M.allLessons(course).find((x) => x.lesson.questions.length >= 5).lesson;
  const room = createClassroom({});
  const info = await room.start({ course, lesson, mode: 'self', port: 0 }); const base = info.local;
  const post = async (op, body, headers = {}) => { const r = await fetch(base + 'api/' + op, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => null) }; };
  try {
    const page = await fetch(base); const csp = page.headers.get('content-security-policy') || '';
    const files = await Promise.all(['app.js', 'player.js', 'quiz.js', 'style.css'].map((f) => fetch(base + f).then((r) => r.status)));
    ok(/^[A-Z2-9]{6}$/.test(info.code) && page.status === 200 && /script-src 'self'/.test(csp) && /connect-src 'self'/.test(csp) && files.every((x) => x === 200), 'a class serves its page under a random code, with a strict content policy');
    const other = await Promise.all([base + 'server.js', base + '..%2f..%2fpackage.json', base.replace(info.code, 'WRONG1')].map((u) => fetch(u).then((r) => r.status)));
    ok(other.every((x) => x === 404), 'nothing else is served: no other files, no way out of the folder, no other codes', other);
    const rebound = await new Promise((resolve) => { const r = http.get({ host: '127.0.0.1', port: info.port, path: `/${info.code}/`, headers: { host: 'attacker.example:' + info.port } }, (res) => { res.resume(); resolve(res.statusCode); }); r.on('error', () => resolve(0)); });
    ok(rebound === 421, 'a web page that points its own name at this computer cannot reach the class', rebound);
    const a = await post('join', { name: '  Ana <b>Learner</b>\u0007 ' }); const b = await post('join', { name: 'ana <b>learner</b>' });
    ok(a.j?.name === 'Ana <b>Learner</b>' && b.j?.name === 'ana <b>learner</b> 2' && (await post('join', { name: '' })).status === 400 && (await post('join', { name: 'x'.repeat(100) })).j.name.length === 40,
      'learners join with a name (kept as plain text, made unique, 40 letters at most)', [a.j?.name, b.j?.name]);
    const big = await post('join', { name: 'x'.repeat(20000) }); const txt = await fetch(base + 'api/join', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    const evil = await post('join', { name: 'Eve' }, { origin: 'http://evil.example' }); const badKey = await post('lesson', { sid: a.j.sid, key: 'nope' });
    ok(big.status === 413 && txt.status === 415 && evil.status === 403 && badKey.status === 401, 'oversized requests, other web pages and wrong keys are refused', [big.status, txt.status, evil.status, badKey.status]);
    ok((await post('lesson', { sid: a.j.sid, key: a.j.key })).status === 409, 'the lesson waits until the teacher starts the class');
    room.control({ id: info.id, action: 'start' });
    const L = await post('lesson', { sid: a.j.sid, key: a.j.key }); const ids = info.ids;
    const leak = ids.map((id) => lesson.questions.find((q) => q.id === id)).filter((q) => q.type !== 'speak').some((q) => { const pq = L.j.lesson.questions.find((x) => x.id === q.id); return pq && ('answer' in pq || 'answers' in pq || 'targets' in pq || 'accept' in pq || (q.type === 'blanks' && JSON.stringify(pq).includes(Q.blanksOf(q.text)[0].answers[0]))); });
    ok(L.status === 200 && L.j.lesson.questions.length === ids.length && !leak, 'learners get the questions without the answers', ids.length);
    let right = 0; const qs = ids.map((id) => lesson.questions.find((q) => q.id === id));
    for (const [i, q] of qs.entries()) { const r = await post('answer', { sid: a.j.sid, key: a.j.key, qid: q.id, response: i === 0 ? '__wrong__' : rightResponse(q) }); if (r.j?.correct) right++; }
    const again = await post('answer', { sid: a.j.sid, key: a.j.key, qid: qs[0].id, response: rightResponse(qs[0]) });
    ok(right === qs.length - 1 && again.j.correct === false, 'every answer is checked on the teacher’s computer, and the first answer counts', { right, of: qs.length });
    await post('finish', { sid: a.j.sid, key: a.j.key });
    const p = room.poll({ id: info.id }); const ana = p.students.find((x) => x.id === a.j.sid);
    ok(ana.finished && ana.answered === qs.length && ana.right === right && p.questions[0].answered === 1 && p.questions[0].right === 0, 'the teacher sees each learner’s progress and how each question went');
    room.control({ id: info.id, action: 'remove', sid: b.j.sid }); room.control({ id: info.id, action: 'lock' });
    ok((await post('state', { sid: b.j.sid, key: b.j.key })).j.removed === true && (await post('join', { name: 'Late' })).status === 403, 'the teacher can remove a learner and close the class to newcomers');
    const out = room.stop({ id: info.id });
    const closed = await fetch(base, { signal: AbortSignal.timeout(1500) }).then(() => false).catch(() => true);
    ok(out.students.length === 1 && out.students[0].answers.length === qs.length && out.students[0].answers[0].given === '' && closed, 'ending the class hands over everyone’s answers and stops its web server');

    const info2 = await room.start({ course, lesson, mode: 'together', port: 0 }); const base2 = info2.local;
    const post2 = async (op, body) => { const r = await fetch(base2 + 'api/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => null) }; };
    const s1 = (await post2('join', { name: 'One' })).j, s2 = (await post2('join', { name: 'Two' })).j;
    room.control({ id: info2.id, action: 'start' });
    let st1 = (await post2('state', { sid: s1.sid, key: s1.key })).j; const q0 = lesson.questions.find((x) => x.id === st1.question?.id);
    const r1 = (await post2('answer', { sid: s1.sid, key: s1.key, qid: q0.id, response: rightResponse(q0) })).j;
    room.control({ id: info2.id, action: 'reveal' });
    const late = await post2('answer', { sid: s2.sid, key: s2.key, qid: q0.id, response: rightResponse(q0) });
    st1 = (await post2('state', { sid: s1.sid, key: s1.key })).j;
    ok(r1.correct === true && r1.points > 100 && late.status === 409 && st1.reveal?.right === true, 'playing together: quick right answers earn more points, and answers close when the teacher shows the answer', { points: r1.points, late: late.status });
    room.control({ id: info2.id, action: 'next' }); room.control({ id: info2.id, action: 'end' });
    st1 = (await post2('state', { sid: s1.sid, key: s1.key })).j;
    ok(st1.phase === 'end' && st1.rank === 1 && st1.of === 2 && st1.top[0].name === 'One', 'at the end each learner sees their place and the top scores');
  } finally { room.stop(); }
}

/* ---------- 7. The app ---------- */
if (args.includes('--no-ui')) skip('the app window (--no-ui)');
else {
  const req = createRequire(import.meta.url); let chromium = null;
  try { ({ chromium } = req('playwright')); } catch { try { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); } catch { /* none */ } }
  if (!chromium) skip('the app window (Playwright is not installed)');
  else await uiTests(chromium);
}

console.log(`\n${passed} passed, ${fails} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(fails ? 1 : 0);

// A one-page PDF with real text (Helvetica), for checking PDF → Learn.
function tinyPDF(lines) {
  const content = `BT /F1 14 Tf 72 720 Td ${lines.map((l, i) => `${i ? '0 -22 Td ' : ''}(${l.replace(/[()\\]/g, '\\$&')}) Tj`).join(' ')} ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
}

async function uiTests(chromium) {
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-learn-shots-')) : null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-learn-'));
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const watch = (pg, tag) => { pg.on('pageerror', (e) => errors.push(`[${tag}] ${e.stack || e.message}`)); pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push(`[${tag}] ${m.text()}`); }); };
  watch(page, 'app');
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n, pg = page) => { if (shots) await pg.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const V = '.app-view[data-app="learn"]';
  const hooks = () => E(async () => {
    const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js'); const { platform } = await import('/src/core/platform.js'); const { unzip } = await import('/src/core/zip.js');
    window.__P = project; window.__inst = () => shell.instance('learn'); window.__dl = []; window.__pdf = []; window.__sent = [];
    platform.download = async (blob, name) => {
      const head = Array.from(new Uint8Array(await blob.slice(0, 4).arrayBuffer())); const isZip = head[0] === 0x50 && head[1] === 0x4b;
      const entry = { name, size: blob.size, type: blob.type, zip: isZip, text: '', files: [] };
      if (isZip) { const m = await unzip(blob); entry.files = [...m.keys()]; const ix = m.get('index.html'); if (ix) entry.text = new TextDecoder().decode(ix); } else entry.text = await blob.text();
      window.__dl.push(entry);
    };
    platform.savePDF = async (html, name, opts) => { window.__pdf.push({ name, html, opts }); return true; };
    const send = shell.send.bind(shell); shell.send = (app, payload) => { window.__sent.push({ app, kind: payload?.kind, slides: payload?.slides?.length || 0, title: payload?.title }); return send(app, payload); };
  });
  const st = () => E(() => { const s = window.__P.data('learn'); const r = s.progress.by[s.progress.active]; return { courses: s.courses.map((c) => ({ id: c.id, title: c.title, sample: c.sample || null, lessons: c.units.reduce((n, u) => n + u.lessons.length, 0), questions: c.units.reduce((n, u) => n + u.lessons.reduce((m, l) => m + l.questions.length, 0), 0) })), xp: r?.xp || 0, lessons: r?.lessons || {}, runs: r?.runs || 0, results: (s.results || []).map((x) => ({ kind: x.kind, lessonId: x.lessonId, students: x.students.map((y) => y.name) })), active: s.active }; });
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); try { return t ? String(await t.run(a || {})) : 'no tool ' + name; } catch (e) { return 'error: ' + e.message; } }, [name, a]);
  const courseData = (id) => E((id) => JSON.parse(JSON.stringify(window.__P.data('learn').courses.find((c) => c.id === id))), id);
  const menu = async (btn, ...items) => { await btn.click(); await wait(200); for (const it of items) { await page.locator('.menu-item', { hasText: it }).first().click(); await wait(250); } };
  const dlCount = () => E(() => window.__dl.length + window.__pdf.length);
  const waitDl = (n0) => page.waitForFunction((n) => window.__dl.length + window.__pdf.length > n, n0, { timeout: 30000 }).then(() => true).catch(() => false);
  const lastDl = () => E(() => { const d = window.__dl[window.__dl.length - 1]; return d ? { ...d, text: d.text.slice(0, 3e6) } : null; });
  /** Answers the question on screen (right, or wrong when bad is set). */
  const answerQ = async (pg, q, bad = false) => {
    if (q.type === 'choice') { const pick = q.choices.find((c) => (bad ? !q.answer.includes(c.id) : q.answer.includes(c.id))); await pg.locator('.lp-opt', { has: pg.locator('.lp-opt-t', { hasText: new RegExp(`^${pick.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().click(); }
    else if (q.type === 'truefalse') await pg.click(`.lp-tf-b[data-v="${bad ? !q.answer : q.answer}"]`);
    else if (q.type === 'type') await pg.fill('.lp-input', bad ? 'zzzz' : q.answers[0]);
    else if (q.type === 'number') await pg.fill('.lp-input', bad ? '99999' : (q.text || String(q.answer)));
    await pg.click('.lp-check');
  };
  /** Answers every question of the lesson on screen (right, or wrong where asked) until the end screen. */
  const playLesson = async (pg, qs, { wrong = new Set() } = {}) => {
    for (let guard = 0; guard < 80; guard++) {
      if (await pg.$('.lp-end')) return true;
      const t = (await pg.textContent('.lp-q').catch(() => '')) || '';
      const q = qs.find((x) => x.prompt && t.includes(x.prompt));
      if (!q) { await pg.waitForTimeout(120); continue; }
      const bad = wrong.has(q.id) && !(await pg.$('.lp-again')); // asked again later: answer right then
      await answerQ(pg, q, bad);
      await pg.waitForSelector('.lp-cont, .lp-end', { timeout: 8000 });
      if (await pg.$('.lp-end')) return true;
      await pg.click('.lp-cont'); await pg.waitForTimeout(150);
    }
    return false;
  };
  try {
    await page.goto(srv.url + '#learn'); await page.waitForSelector(`${V}.active .ln-hero`, { timeout: 30000 }); await wait(400);
    await hooks();

    /* home and a sample course */
    ok(await page.locator(`${V} .ln-sample`).count() === SAMPLES.length, `the home page offers the ${SAMPLES.length} sample courses`);
    await shot('01-home');
    await page.click(`${V} .ln-sample:has-text("Solar System")`); await page.waitForSelector(`${V} .ln-map`); await wait(300);
    let s = await st(); const solar = s.courses[0];
    ok(s.courses.length === 1 && solar.sample === 'solar' && await page.locator(`${V} .ln-ls`).count() === solar.lessons, 'a sample course becomes your own copy and opens on its course map', s.courses);
    await shot('02-course-map');

    /* a course made by the AI tools, played in the app */
    const made = await tool('learn_new_course', { title: 'Test course', subject: 'science', level: 'adults', units: [{ title: 'Basics', lessons: [
      { title: 'First steps', questions: [{ type: 'choice', prompt: 'Which gas do plants take in?', answer: 'Carbon dioxide', wrong: ['Oxygen', 'Helium', 'Neon'] }, { type: 'truefalse', prompt: 'Water boils at 100 °C at sea level.', answer: true }, { type: 'type', prompt: 'What is H2O called?', answers: ['Water'] }, { type: 'number', prompt: 'How many legs has an insect?', answer: 6 }] },
      { title: 'Next steps', questions: [{ type: 'choice', prompt: 'Which planet is red?', answer: 'Mars', wrong: ['Venus', 'Jupiter', 'Mercury'] }, { type: 'truefalse', prompt: 'The Moon makes its own light.', answer: false }, { type: 'type', prompt: 'Which star is closest to Earth?', answers: ['The Sun', 'Sun'] }] }] }] });
    ok(/Made “Test course” with 2 lessons and 7 questions/.test(made), 'the AI tool makes a course and opens it in the editor', made);
    await page.waitForSelector(`${V} .ln-ed`); await wait(300);
    s = await st(); const test = s.courses.find((c) => c.title === 'Test course');
    ok(test && s.courses[0].id === test.id && s.active === test.id, 'the new course is first in the list and open');
    const cd = await courseData(test.id); const L1 = cd.units[0].lessons[0], L2 = cd.units[0].lessons[1];
    ok(L1.questions.every((q) => q.ai), 'questions from AI are marked for the person to check');
    await shot('03-editor');

    /* the editor: add a question, undo and redo */
    await page.click(`${V} .ln-ol-ls:has-text("First steps")`).catch(() => { }); await wait(200);
    const n0 = (await courseData(test.id)).units[0].lessons[0].questions.length;
    await page.click(`${V} .ln-add .ln-type:has-text("${Q.TYPES.truefalse.label}")`); await wait(300);
    const n1 = (await courseData(test.id)).units[0].lessons[0].questions.length;
    await page.keyboard.press('Escape'); await page.click(`${V} .ln-top button[aria-label^="Undo"]`); await wait(300);
    const n2 = (await courseData(test.id)).units[0].lessons[0].questions.length;
    await page.click(`${V} .ln-top button[aria-label^="Redo"]`); await wait(300);
    const n3 = (await courseData(test.id)).units[0].lessons[0].questions.length;
    ok(n1 === n0 + 1 && n2 === n0 && n3 === n0 + 1, 'a question can be added in the editor, undone and redone', { n0, n1, n2, n3 });
    await page.click(`${V} .ln-top button[aria-label^="Undo"]`); await wait(300);
    const tdel = await tool('learn_delete_question', { questionId: L2.questions[2].id }); await page.click(`${V} .ln-top button[aria-label^="Undo"]`); await wait(300);
    ok(/Deleted/.test(tdel) && (await courseData(test.id)).units[0].lessons[1].questions.length === 3, 'a question the AI deleted comes back with Undo');

    /* learning: play the first lesson with one mistake */
    await page.click(`${V} .ln-tabs button:has-text("Learn")`); await page.waitForSelector(`${V} .ln-map`); await wait(200);
    await page.click(`${V} .ln-ls:has-text("First steps")`); await page.waitForSelector(`${V} .ln-play .lp-q`); await wait(200);
    await shot('04-playing');
    const finished = await playLesson(page, L1.questions, { wrong: new Set([L1.questions[2].id]) });
    ok(finished, 'the lesson plays to its end screen');
    await wait(400); await shot('05-lesson-end');
    s = await st();
    ok(s.xp === 3 * 10 + 5 && s.lessons[L1.id]?.stars === 1 && s.runs === 1, 'XP and stars are saved: 10 for each right first time, 5 for the one put right later; 3 of 4 first time is 1 star', { xp: s.xp, lesson: s.lessons[L1.id] });
    ok(await page.isVisible(`${V} .lp-end :text("Next lesson")`), 'the end screen offers the next lesson');
    await page.click(`${V} .lp-end :text("Next lesson")`); await page.waitForSelector(`${V} .ln-play .lp-q`);
    ok(await playLesson(page, L2.questions), 'the next lesson plays too'); await wait(300);
    s = await st();
    ok(s.lessons[L2.id]?.stars === 3 && s.xp === 35 + 30 + 15, 'a perfect lesson earns 3 stars and the bonus', { xp: s.xp, lesson: s.lessons[L2.id] });
    await page.keyboard.press('Escape'); await wait(300);
    if (await page.$(`${V} .ln-play`)) { await page.click(`${V} .lp-end button:has-text("Done")`).catch(() => { }); await wait(300); }
    ok(!(await page.$(`${V} .ln-play`)) && await page.isVisible(`${V} .ln-map`), 'leaving the end screen goes back to the course map');
    await page.click(`${V} button[aria-label="All courses"]`); await page.waitForSelector(`${V} .ln-hero`); await wait(200);
    const statXP = await page.locator(`${V} .ln-stat-v`).nth(2).textContent();
    ok(statXP.replace(/\D/g, '') === String(s.xp) && /1/.test(await page.locator(`${V} .ln-stat-v`).first().textContent()), 'the home page shows the XP and a 1-day streak', statXP);
    await shot('06-home-after');

    /* makers: a word list and math practice */
    await page.click(`${V} .ln-tile:has-text("From notes or a word list")`); await page.waitForSelector('.modal textarea.ln-ta');
    await page.fill('.modal textarea.ln-ta', 'dog - perro\ncat - gato\nhouse - casa\nwater - agua\nbread - pan\napple - manzana\nbook - libro\ntable - mesa\nchair - silla');
    await wait(400); await page.fill('.modal input.ln-in[placeholder="Course title"]', 'Spanish words');
    ok(/Found 9 pairs/.test(await page.locator('.modal').textContent()), 'the notes maker sees a word list');
    await page.click('.modal .btn-primary'); await page.waitForSelector(`${V} .ln-ed`); await wait(300);
    s = await st(); const words = s.courses.find((c) => c.title === 'Spanish words');
    ok(words && words.lessons >= 1 && words.questions >= 18, 'a word list becomes a course with several questions for each word', words);
    await page.click(`${V} button[aria-label="All courses"]`); await page.waitForSelector(`${V} .ln-hero`);
    await page.click(`${V} .ln-tile:has-text("Math practice")`); await page.waitForSelector('.modal');
    await page.click('.modal .btn-primary'); await wait(500);
    s = await st(); const math = s.courses.find((c) => c.title === 'Math practice');
    ok(math && math.questions === 10, 'math practice makes a course of 10 questions', math);

    /* sharing: the web page, played in a browser, and its results file read back */
    await E((id) => window.__inst(), null);
    await page.click(`${V} button[aria-label="All courses"]`); await page.waitForSelector(`${V} .ln-hero`);
    await page.click(`${V} .ln-course:has-text("Test course")`); await page.waitForSelector(`${V} .ln-map`); await wait(200);
    let k = await dlCount();
    await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Web page that works offline');
    await page.waitForSelector('.modal'); await shot('07-web-dialog'); await page.click('.modal .btn-primary');
    ok(await waitDl(k), 'the web page is saved');
    let dl = await lastDl();
    ok(dl.name === 'Test course.html' && /<!DOCTYPE html>/.test(dl.text) && /Content-Security-Policy/.test(dl.text) && !dl.text.includes('Carbon dioxide'), 'one HTML file, with a strict content policy and the answers not in plain text', { name: dl.name, size: dl.size });
    const htmlPath = path.join(tmp, 'course.html'); fs.writeFileSync(htmlPath, dl.text);
    const web = await ctx.newPage(); watch(web, 'web page');
    await web.goto('file://' + htmlPath); await web.waitForSelector('.ep-welcome input'); await shot('08-web-welcome', web);
    await web.fill('.ep-welcome input', 'Ana Learner'); await web.click('.ep-welcome .ep-go'); await web.waitForSelector('.ep-ls');
    ok(await web.locator('.ep-ls').count() === 2 && /Test course/.test(await web.textContent('h1')), 'the web page lists the lessons');
    await web.click('.ep-ls:has-text("First steps")'); await web.waitForSelector('.lp-q');
    ok(await playLesson(web, L1.questions, { wrong: new Set([L1.questions[0].id]) }), 'a learner plays a lesson on the web page');
    await shot('09-web-end', web);
    await web.keyboard.press('Escape'); await wait(300);
    if (await web.$('.lp-end')) await web.click('.lp-end button:has-text("Done")').catch(() => { });
    await web.waitForSelector('.ep-results');
    ok(/35 XP/.test(await web.textContent('.ep-stats')) && await web.locator('.ep-ls.done').count() === 1, 'the web page keeps the learner’s XP and the finished lesson', await web.textContent('.ep-stats'));
    const [download] = await Promise.all([web.waitForEvent('download', { timeout: 10000 }), web.click('.ep-results .ep-go')]);
    const resPath = path.join(tmp, 'results.json'); await download.saveAs(resPath); const resJson = JSON.parse(fs.readFileSync(resPath, 'utf8'));
    ok(resJson.format === 'enterprise-learn-result' && resJson.student === 'Ana Learner' && resJson.runs.length === 1 && resJson.runs[0].lessonId === L1.id && resJson.runs[0].answers.length === 4, 'the learner saves a results file for the teacher', { student: resJson.student, runs: resJson.runs?.length });
    await web.reload(); await web.waitForSelector('.ep-ls');
    ok(/Ana Learner/.test(await web.textContent('.ep-head')), 'progress on the web page survives a reload');
    await web.close();
    // the teacher opens it
    await page.setInputFiles?.('input[type=file]', []).catch(() => { });
    await E(async (text) => { const f = new File([text], 'Ana results.json', { type: 'application/json' }); await window.__inst().acceptFiles([f]); }, fs.readFileSync(resPath, 'utf8')); await wait(400);
    s = await st();
    ok(s.results.length === 1 && s.results[0].kind === 'file' && s.results[0].lessonId === L1.id && s.results[0].students[0] === 'Ana Learner', 'the teacher adds the results file to the course', s.results);
    await page.click(`${V} .ln-tabs button:has-text("Results")`); await page.waitForSelector(`${V} .ln-run, ${V} .ln-runs`); await wait(300);
    ok(/Ana Learner/.test(await page.locator(`${V} .ln-body`).textContent()), 'the results page shows the learner');
    await shot('10-results');

    /* SCORM, course file, quiz formats, worksheets, slides */
    await page.click(`${V} .ln-tabs button:has-text("Learn")`); await page.waitForSelector(`${V} .ln-map`);
    k = await dlCount(); await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Package for a learning platform'); await page.waitForSelector('.modal'); await page.click('.modal .btn-primary'); await waitDl(k); dl = await lastDl();
    ok(dl.zip && dl.files.includes('imsmanifest.xml') && dl.files.includes('index.html') && /'scorm'/.test(dl.text), 'SCORM: a zip with the manifest and the course page in SCORM mode', { name: dl.name, files: dl.files });
    k = await dlCount(); await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Enterprise course file'); await waitDl(k); dl = await lastDl();
    const ef = JSON.parse(dl.text); ok(dl.name.endsWith('.elearn') && ef.format === 'enterprise-learn' && ef.course.id === test.id && ef.course.units[0].lessons[0].id === L1.id, 'the course file keeps the course with its ids', dl.name);
    for (const [item, ext] of [['GIFT text', '.gift'], ['QTI 1.2', '.zip'], ['Spreadsheet', '.csv']]) {
      k = await dlCount(); await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Questions for other quiz tools', item); await waitDl(k); dl = await lastDl();
      ok(dl.name.endsWith(ext) && dl.size > 100, `questions for other quiz tools: ${item}`, dl.name);
    }
    k = await dlCount(); await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Printable worksheets'); await page.waitForSelector('.modal'); await shot('11-worksheet-dialog'); await page.click('.modal .btn-primary'); await waitDl(k);
    const pdf = await E(() => { const p = window.__pdf[window.__pdf.length - 1]; return p ? { name: p.name, qs: (p.html.match(/class="q"/g) || []).length, key: /Answer key/.test(p.html), co2: /Carbon dioxide/.test(p.html) } : null; });
    ok(pdf && pdf.qs === 7 && pdf.key && pdf.co2, 'worksheets: every question, and an answer key at the end', pdf);
    await menu(page.locator(`${V} .ln-top button:has-text("Share")`), 'Make slides in Presents'); await wait(800);
    const sent = await E(() => window.__sent.find((x) => x.app === 'presents'));
    ok(sent && sent.kind === 'outline' && sent.slides === 1 + 2 + 7, 'the course becomes slides in Presents (title, a slide per lesson and per question)', sent);
    await page.evaluate(() => (location.hash = 'learn')); await page.waitForSelector(`${V}.active`); await wait(300);

    /* opening the course file again */
    const efText = JSON.stringify(ef);
    await E(async (text) => { const f = new File([text], 'Test course.elearn'); window.__done = window.__inst().acceptFiles([f]); }, efText); await page.waitForSelector('.modal'); await wait(200);
    ok(/already here/.test(await page.locator('.modal').textContent()), 'opening a course that is already here asks what to do');
    await page.click('.modal button:has-text("Keep both")'); await wait(400);
    s = await st(); const copies = s.courses.filter((c) => c.title.startsWith('Test course'));
    ok(copies.length === 2 && new Set(copies.map((c) => c.id)).size === 2, 'keeping both makes a copy with its own ids', copies);

    /* AI tools that read */
    const prog = await tool('learn_progress'); const read = await tool('learn_read', { lessonId: L1.id });
    ok(/80 XP/.test(prog) && /First steps/.test(read) && /Which gas do plants take in/.test(read) && /Question ids: 1=q/.test(read), 'the AI tools read progress and lessons (with ids to change them by)', read.slice(0, 300));

    /* a live class: learners join from their own devices on the network */
    await page.click(`${V} button[aria-label="All courses"]`).catch(() => { }); await wait(300);
    await page.locator(`${V} .ln-course`, { hasText: /Test course(?! \(copy\))/ }).first().click(); await page.waitForSelector(`${V} .ln-map`); await wait(300);
    const LQ = (await courseData(test.id)).units[0].lessons[0].questions; const resultsBefore = (await st()).results.length;
    await page.click(`${V} .ln-top button:has-text("Live class")`); await page.waitForSelector(`${V} .ln-class .ln-class-go`); await wait(200);
    ok(/Run a live class/.test(await page.textContent(`${V} .ln-class`)), 'the live class opens on its set-up page');
    await shot('13-class-setup');
    await page.click(`${V} .ln-class-go`); await page.waitForSelector(`${V} .ln-class .ln-join`, { timeout: 15000 }); await wait(300);
    const lanUrl = (await page.$(`${V} .ln-join-url`)) ? 'http://' + (await page.textContent(`${V} .ln-join-url`)).trim() + '/' : null;
    if (lanUrl) {
      const r = await fetch(lanUrl).catch((e) => ({ status: e.message })); const qr = await page.$(`${V} .ln-qr svg path`);
      ok(r.status === 200 && qr, 'the class shows its network address, which answers, and a QR code to scan', { lanUrl, status: r.status });
    } else skip('the network address (this machine has no network)');
    const [stu1] = await Promise.all([ctx.waitForEvent('page'), page.click(`${V} .ln-join button:has-text("Try it")`)]);
    watch(stu1, 'learner 1'); await stu1.waitForSelector('.lc-in', { timeout: 15000 }); const classUrl = stu1.url();
    await shot('14-learner-join', stu1);
    await stu1.fill('.lc-in', 'Sam'); await stu1.click('.lc-go'); await stu1.waitForSelector('text=You’re in, Sam!', { timeout: 8000 });
    const stu2 = await ctx.newPage(); watch(stu2, 'learner 2'); await stu2.goto(classUrl); await stu2.waitForSelector('.lc-in');
    await stu2.fill('.lc-in', 'Kim'); await stu2.press('.lc-in', 'Enter'); await stu2.waitForSelector('text=You’re in, Kim!', { timeout: 8000 });
    ok(await page.waitForFunction((v) => document.querySelectorAll(`${v} .ln-student`).length === 2, V, { timeout: 8000 }).then(() => true).catch(() => false), 'two learners join from their own browsers and the teacher sees them');
    await page.bringToFront(); await wait(400); await shot('15-class-lobby');
    await page.click(`${V} .ln-class-start`);
    await stu1.waitForSelector('.lp-q', { timeout: 10000 }); await stu2.waitForSelector('.lp-q', { timeout: 10000 });
    const leaked = await stu1.evaluate(() => [...document.scripts].some((x) => x.textContent.length > 0));
    ok(!leaked, 'the learners’ page has no inline scripts (strict content security)');
    ok(await playLesson(stu1, LQ), 'a learner plays the lesson on their own device; the teacher’s computer checks each answer');
    ok(await playLesson(stu2, LQ, { wrong: new Set([LQ[0].id]) }), 'a second learner plays too, with a mistake (no second try in a class)');
    await page.waitForFunction((v) => document.querySelectorAll(`${v} .ln-class-table .ln-pill.ok`).length === 2, V, { timeout: 8000 }).catch(() => { });
    const tableText = await page.textContent(`${V} .ln-class-body`);
    ok(/Sam/.test(tableText) && /Kim/.test(tableText) && /100%/.test(tableText) && (await page.locator(`${V} .ln-class-table .ln-pill.ok`).count()) === 2, 'the teacher sees each learner’s progress and score as they go', tableText.slice(0, 300));
    await page.bringToFront(); await wait(400); await shot('16-class-progress');
    await page.click(`${V} .ln-class-end`); await page.waitForSelector('.modal'); await page.click('.modal button:has-text("End the class")');
    await page.waitForSelector(`${V} .ln-class-done`, { timeout: 15000 });
    ok(/2 learners answered/.test(await page.textContent(`${V} .ln-class-done`)), 'ending the class keeps everyone’s answers');
    await stu1.waitForSelector('text=The class has finished', { timeout: 8000 }).catch(() => { });
    ok(/The class has finished/.test(await stu1.textContent('body')) && /100%/.test(await stu1.textContent('body')), 'the learner sees the class finish, with their score');
    ok(await fetch(classUrl, { signal: AbortSignal.timeout(2000) }).then(() => false).catch(() => true), 'the class’s web server stops when the class ends');
    await page.click(`${V} .ln-class-done button:has-text("See the results")`); await page.waitForSelector(`${V} .ln-run`); await wait(400);
    const resText = await page.textContent(`${V} .ln-runs`);
    ok(!(await page.$(`${V} .ln-class`)) && /Sam/.test(resText) && /Kim/.test(resText) && (await st()).results.length === resultsBefore + 1, 'the class’s answers open in Results', resText.slice(0, 200));
    await shot('17-class-results');

    /* a live class played together, led by the teacher */
    await page.click(`${V} .ln-top button:has-text("Live class")`); await page.waitForSelector(`${V} .ln-class-go`);
    await page.click(`${V} .ln-class .segmented button:has-text("Together")`); await page.click(`${V} .ln-class-go`); await page.waitForSelector(`${V} .ln-join`, { timeout: 15000 });
    const [stu3] = await Promise.all([ctx.waitForEvent('page'), page.click(`${V} .ln-join button:has-text("Try it")`)]);
    watch(stu3, 'learner 3'); await stu3.setViewportSize({ width: 400, height: 760 }); await stu3.waitForSelector('.lc-in', { timeout: 15000 });
    await stu3.fill('.lc-in', 'Lee'); await stu3.click('.lc-go'); await stu3.waitForSelector('text=You’re in, Lee!', { timeout: 8000 });
    await page.waitForSelector(`${V} .ln-student`); await page.click(`${V} .ln-class-start`);
    let together = true;
    for (let i = 0; i < LQ.length; i++) {
      await stu3.waitForSelector('.lp-q', { timeout: 10000 }); const qt = await stu3.textContent('.lp-q'); const q = LQ.find((x) => x.prompt && qt.includes(x.prompt));
      if (!q) { together = false; break; }
      if (i === 0) await shot('18-learner-question', stu3);
      await answerQ(stu3, q); await stu3.waitForSelector('.lp-cont', { timeout: 8000 }); await stu3.click('.lp-cont'); await stu3.waitForSelector('.lc-res', { timeout: 8000 });
      if (!/Right!/.test(await stu3.textContent('.lc-res'))) together = false;
      await page.waitForFunction((v) => document.querySelector(`${v} .ln-class-big`)?.textContent === '1', V, { timeout: 8000 });
      if (i === 0) { await page.bringToFront(); await wait(300); await shot('19-class-question'); }
      await page.click(`${V} .ln-class-reveal`); await page.waitForSelector(`${V} .ln-class-ans`);
      if (i === 0) { await stu3.waitForSelector('.lc-ans', { timeout: 8000 }).catch(() => { }); ok(/Answer:/.test(await page.textContent(`${V} .ln-class-ans`)) && (await stu3.$('.lc-ans')), 'the teacher reveals the answer on every screen'); }
      await page.click(`${V} .ln-class-next`); await wait(250);
    }
    ok(together, 'everyone answers the same question at once, and the teacher moves the class on');
    await page.waitForSelector(`${V} .ln-podium .ln-pod`, { timeout: 8000 });
    ok(/Lee/.test(await page.textContent(`${V} .ln-podium`)), 'the final scores show who did best');
    await stu3.waitForSelector('text=The class has finished', { timeout: 8000 }).catch(() => { });
    ok(/1st of 1/.test(await stu3.textContent('body')), 'the learner sees their points and place', (await stu3.textContent('body')).slice(0, 200));
    await page.bringToFront(); await wait(400); await shot('20-class-podium'); await shot('21-learner-end', stu3);
    await page.click(`${V} .ln-class-end`); await page.waitForSelector(`${V} .ln-class-done`, { timeout: 15000 });
    await page.click(`${V} .ln-class-done button:has-text("Close")`); await wait(300);
    ok(!(await page.$(`${V} .ln-class`)) && (await st()).results.length === resultsBefore + 2, 'closing the class returns to the course, with its results kept');
    for (const pg of [stu1, stu2, stu3]) await pg.close();

    /* the window is narrow */
    await page.setViewportSize({ width: 900, height: 800 }); await page.click(`${V} button[aria-label="All courses"]`).catch(() => { }); await wait(400);
    const over = await E((v) => { const b = document.querySelector(`${v} .ln-body`); return b ? b.scrollWidth - b.clientWidth : 0; }, V);
    ok(over <= 1, 'nothing sticks out of a narrow window', over); await shot('12-narrow');
    await page.setViewportSize({ width: 1440, height: 900 });

    /* other apps send their words to Learn; Home has a way in */
    const openIn = (app, payload) => E(async ([app, payload]) => { const { shell } = await import('/src/core/shell.js'); if (payload?.pdf) payload = { kind: 'pdf', name: payload.name, blob: new Blob([payload.pdf], { type: 'application/pdf' }) }; await shell.send(app, payload); }, [app, payload]);
    const sendFrom = (app) => E(async (app) => { const { shell } = await import('/src/core/shell.js'); const t = shell.instance(app)?.sendTargets?.().find((x) => x.app === 'learn'); if (!t) return 'no Learn target'; await t.run(); return 'ok'; }, app);
    const maker = async () => {
      await page.waitForSelector('.modal textarea.ln-ta', { timeout: 10000 }).catch(() => { }); await wait(600);
      return E(() => ({ learn: !!document.querySelector('.app-view[data-app="learn"].active'), text: document.querySelector('.modal textarea.ln-ta')?.value || '', info: document.querySelector('.modal .ln-help')?.textContent || '', title: document.querySelector('.modal input.ln-in[placeholder="Course title"]')?.value || '' }));
    };
    const closeMaker = async () => { await page.click('.modal button:has-text("Cancel")').catch(() => { }); await wait(300); };
    await openIn('writings', { kind: 'markdown', title: 'Rivers', markdown: '# Rivers\n\nThe Nile is the longest river in Africa. The Amazon carries more water than any other river. The Danube flows through ten countries in Europe.' }); await wait(700);
    let r = await sendFrom('writings'), m = await maker();
    ok(r === 'ok' && m.learn && m.text.includes('The Amazon carries more water') && /Notes with \d+ sentences/.test(m.info) && m.title === 'Rivers', 'Writings → Learn: a document opens the notes maker with its text and title', { r, ...m, text: m.text.slice(0, 80) });
    await closeMaker();
    await openIn('sheets', { kind: 'table', name: 'Spanish words', rows: [['Word', 'Meaning'], ['hola', 'hello'], ['gracias', 'thank you'], ['adiós', 'goodbye'], ['por favor', 'please']] }); await wait(700);
    r = await sendFrom('sheets'); m = await maker();
    ok(r === 'ok' && m.learn && /Found 4 pairs: “hola” → “hello”/.test(m.info) && m.title === 'Spanish words', 'Spreadsheets → Learn: two columns become word pairs (the header row is left out)', { r, ...m, text: m.text.slice(0, 80) });
    await closeMaker();
    await openIn('presents', { kind: 'outline', title: 'Volcanoes', slides: [{ title: 'Volcanoes' }, { title: 'How volcanoes form', bullets: ['Magma rises through cracks in the crust.', 'Pressure builds until the volcano erupts.'] }, { title: 'Famous volcanoes', bullets: ['Mount Vesuvius buried the city of Pompeii.', 'Mauna Loa is the largest volcano on Earth.'] }] }); await wait(900);
    r = await sendFrom('presents'); m = await maker();
    ok(r === 'ok' && m.learn && /crust\.\s*\n\s*Pressure builds/.test(m.text) && m.text.includes('Mauna Loa is the largest volcano') && m.title === 'Volcanoes', 'Presents → Learn: the slides\' titles and bullets, one per line', { r, ...m, text: m.text.slice(0, 160) });
    await closeMaker();
    await openIn('pdf', { name: 'Facts.pdf', pdf: tinyPDF(['The Nile is the longest river in Africa.', 'Mount Everest is the highest mountain on Earth.']) });
    await page.waitForFunction(async () => { const { shell } = await import('/src/core/shell.js'); return shell.instance('pdf')?.sendTargets?.().some((x) => x.app === 'learn'); }, null, { timeout: 15000 }).catch(() => { }); await wait(500);
    r = await sendFrom('pdf'); m = await maker();
    ok(r === 'ok' && m.learn && m.text.includes('The Nile is the longest river in Africa.') && m.text.includes('Mount Everest') && /^Facts/.test(m.title), 'PDF → Learn: the PDF\'s text', { r, ...m, text: m.text.slice(0, 120) });
    await closeMaker();
    await E(async () => { const { shell } = await import('/src/core/shell.js'); await shell.open('home'); }); await wait(500);
    await page.click('.home-chips button:has-text("Make a quiz or a course")'); await page.waitForSelector(`${V}.active`, { timeout: 8000 }).catch(() => { }); await wait(400);
    ok(await E((v) => !!document.querySelector(`${v}.active .ln-wrap`), V), 'Home: “Make a quiz or a course” opens Learn');

    /* saved and opened again */
    const before = (await st()).courses.length;
    await E(async () => { await window.__P.save?.(); }); await wait(500);
    await page.reload(); await page.waitForSelector(`${V}.active .ln-wrap`, { timeout: 30000 }); await wait(800); await hooks();
    s = await st();
    ok(s.courses.length === before && s.xp === 80 && s.results.length === 3, 'after a restart the courses, XP and results are all still there', { courses: s.courses.length, xp: s.xp });

    ok(!errors.length, 'no errors in the console', errors.slice(0, 8).join('\n'));
  } catch (e) {
    ok(false, 'the app window test ran to the end', e.stack || e.message);
    await shot('99-failed').catch(() => { });
    if (errors.length) console.log(errors.slice(0, 8).join('\n'));
  } finally {
    await browser.close(); await srv.close?.();
    fs.rmSync(tmp, { recursive: true, force: true });
    if (shots) console.log(`screenshots: ${shots}`);
  }
}
