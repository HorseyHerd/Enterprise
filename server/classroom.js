// Live classes for Enterprise Learn. While a teacher runs a class, a small web server on the local network serves the
// lesson to learners' own devices (phones, tablets, laptops) under a random code. Learners never get the answers:
// questions go out without them and every answer is checked here. One class runs at a time and the server stops when
// the class ends. Requests are small (16 KB), rate limited, and only the few files the page needs are served.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as Q from '../src/apps/learn/quiz.js';

const LEARN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'apps', 'learn');
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const MAX_STUDENTS = 300, MAX_BODY = 16 * 1024, MAX_MEDIA = 40e6, MAX_QUESTIONS = 300;
const SKIP = new Set(['flashcard', 'speak']); // checked by the learner themselves: not for a class
const IMG = /^image\/(png|jpeg|gif|webp|svg\+xml)$/, AUD = /^audio\/[\w.+-]+$/;
// Learners open the class by its number address. Refusing other host names stops web pages that point their own name at
// this computer (DNS rebinding) from reaching the class.
const HOST_OK = /^(?:(?:\d{1,3}\.){3}\d{1,3}|localhost|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;
const lanAddresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const eq = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const rand32 = () => crypto.randomBytes(4).readUInt32LE(0);

/** What a learner gave, as text for the teacher's results. */
export function givenText(q, r) {
  try {
    const t = (id, list) => list?.find((x) => x.id === id)?.text ?? '';
    switch (q.type) {
      case 'choice': case 'multi': return (Array.isArray(r) ? r : [r]).map((id) => t(id, q.choices)).filter(Boolean).join(', ');
      case 'truefalse': return r === true || r === 'true' ? 'True' : r === false || r === 'false' ? 'False' : '';
      case 'match': return Object.entries(r || {}).map(([id, right]) => `${t(id, q.pairs.map((p) => ({ id: p.id, text: p.left })))} → ${right}`).join('; ');
      case 'order': return (Array.isArray(r) ? r : []).map((id) => t(id, q.items)).join(' → ');
      case 'sort': { const items = q.groups.flatMap((g) => g.items); return Object.entries(r || {}).map(([id, g]) => `${t(id, items)}: ${t(g, q.groups.map((x) => ({ id: x.id, text: x.name })))}`).join('; '); }
      case 'words': case 'blanks': return Array.isArray(r) ? r.join(q.type === 'words' ? ' ' : ', ') : String(r ?? '');
      case 'hotspot': return r && Number.isFinite(+r.x) ? `(${Math.round(r.x * 100)}%, ${Math.round(r.y * 100)}%)` : '';
      case 'open': return String(r?.text ?? r ?? '');
      default: return typeof r === 'string' || typeof r === 'number' ? String(r) : '';
    }
  } catch { return ''; }
}

/** Points in a class played together: 100 for a right answer, up to 50 more for answering quickly. */
const pointsFor = (res, ms) => (res.correct === true ? 100 + Math.max(0, Math.round(50 * (1 - ms / 20000))) : res.score > 0 ? Math.round(100 * res.score) : 0);

export function createClassroom({ log = () => { } } = {}) {
  let cls = null; let files = null;

  async function loadFiles() {
    if (files) return files;
    const read = (f) => fs.readFile(path.join(LEARN, f), 'utf8');
    const [quiz, player, app] = await Promise.all([read('quiz.js'), read('player.js'), read('class-student.js')]);
    const { PLAYER_CSS } = await import('../src/apps/learn/player.js');
    const { STUDENT_CSS } = await import('../src/apps/learn/class-student.js');
    files = { 'quiz.js': quiz, 'player.js': player, 'app.js': app, 'style.css': PLAYER_CSS + '\n' + STUDENT_CSS };
    return files;
  }

  /* ---------------- the teacher's side (through the app's own, authenticated server) ---------------- */
  async function start({ course = {}, lesson = {}, mode = 'self', media = {}, port } = {}) {
    if (cls) stop();
    const questions = (Array.isArray(lesson.questions) ? lesson.questions : []).filter((q) => q && Q.TYPES[q.type] && !SKIP.has(q.type) && Q.playable(q)).slice(0, MAX_QUESTIONS);
    if (!questions.length) throw new Error('This lesson has no questions that can be used in a class.');
    const mediaMap = new Map(); let total = 0;
    for (const [id, m] of Object.entries(media || {})) {
      if (!/^[\w-]{1,80}$/.test(id) || !m || typeof m.data !== 'string' || !(IMG.test(m.mime) || AUD.test(m.mime))) continue;
      const buf = Buffer.from(m.data, 'base64'); total += buf.length; if (total > MAX_MEDIA) break;
      mediaMap.set(id, { mime: m.mime, buf });
    }
    await loadFiles();
    const code = Array.from(crypto.randomBytes(6), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
    cls = {
      id: 'class_' + crypto.randomBytes(6).toString('hex'), code, mode: mode === 'together' ? 'together' : 'self',
      course: { title: clean(course.title, 140) || 'Class', color: /^#[0-9a-f]{6}$/i.test(course.color || '') ? course.color : '#6366f1', lang: clean(course.lang, 12) || 'en', target: clean(course.target, 12) },
      lesson: { id: clean(lesson.id, 40), title: clean(lesson.title, 140), settings: { shuffle: !!lesson.settings?.shuffle, shuffleChoices: lesson.settings?.shuffleChoices !== false } },
      questions, byId: new Map(questions.map((q) => [q.id, q])), media: mediaMap,
      phase: 'lobby', index: -1, openedAt: 0, locked: false, started: 0, created: Date.now(),
      students: new Map(), hits: new Map(), srv: null, port: 0,
    };
    const srv = http.createServer((req, res) => handle(req, res).catch((e) => { try { reply(res, 500, { error: 'Something went wrong' }); } catch { /* gone */ } log('class: ' + e.message); }));
    srv.headersTimeout = 10000; srv.requestTimeout = 15000; srv.keepAliveTimeout = 5000; srv.maxConnections = 1200;
    const tryPorts = Number.isInteger(port) ? [port] : [7300, 7301, 7302, 7303, 7304, 7305, 0];
    for (const p of tryPorts) {
      try { await new Promise((ok, bad) => { srv.once('error', bad); srv.listen(p, '0.0.0.0', () => { srv.off('error', bad); ok(); }); }); break; }
      catch (e) { if (p === tryPorts[tryPorts.length - 1]) { cls = null; throw new Error('Could not open the class on the network: ' + e.message); } }
    }
    cls.srv = srv; cls.port = srv.address().port;
    log(`class ${cls.code} on port ${cls.port}`);
    return info();
  }
  const info = () => cls && { id: cls.id, code: cls.code, port: cls.port, mode: cls.mode, local: `http://127.0.0.1:${cls.port}/${cls.code}/`, urls: lanAddresses().map((a) => `http://${a}:${cls.port}/${cls.code}/`), questions: cls.questions.length, ids: cls.questions.map((q) => q.id) };
  const need = (id) => { if (!cls || cls.id !== id) throw new Error('This class has ended.'); return cls; };

  function studentRow(s) {
    const counted = [...s.answers.values()].filter((a) => a.correct !== null);
    return { id: s.id, name: s.name, joined: s.joined, last: s.last, removed: s.removed, finished: s.finished, answered: s.answers.size, right: counted.filter((a) => a.correct).length,
      score: counted.length ? Math.round((100 * counted.reduce((n, a) => n + a.score * a.points, 0)) / counted.reduce((n, a) => n + a.points, 0)) : 0, points: s.points, ms: (s.finished || Date.now()) - (s.began || s.joined) };
  }
  function poll({ id }) {
    const c = need(id); const live = [...c.students.values()].filter((s) => !s.removed);
    const questions = c.questions.map((q) => {
      const ans = live.map((s) => s.answers.get(q.id)).filter(Boolean); const counts = Object.create(null);
      if (q.type === 'choice' || q.type === 'multi' || q.type === 'truefalse') for (const a of ans) for (const k of [].concat(a.raw)) counts[String(k)] = (counts[String(k)] || 0) + 1;
      return { id: q.id, answered: ans.length, right: ans.filter((a) => a.correct).length, pending: ans.filter((a) => a.correct === null).length, counts };
    });
    return { ...info(), phase: c.phase, index: c.index, qid: c.index >= 0 ? c.questions[c.index]?.id ?? null : null, locked: c.locked, started: c.started, openedAt: c.openedAt, now: Date.now(), students: [...c.students.values()].map(studentRow), questions };
  }
  function control({ id, action, sid }) {
    const c = need(id);
    if (action === 'start') { if (c.phase === 'lobby') { c.started = Date.now(); if (c.mode === 'together') openQuestion(c, 0); else c.phase = 'running'; } }
    else if (action === 'reveal') { if (c.mode === 'together' && c.phase === 'question') c.phase = 'reveal'; }
    else if (action === 'next') { if (c.mode === 'together' && (c.phase === 'question' || c.phase === 'reveal')) { if (c.index + 1 < c.questions.length) openQuestion(c, c.index + 1); else c.phase = 'end'; } }
    else if (action === 'end') c.phase = 'end';
    else if (action === 'lock' || action === 'unlock') c.locked = action === 'lock';
    else if (action === 'remove') { const s = c.students.get(sid); if (s) s.removed = true; }
    else throw new Error('Unknown action');
    return poll({ id });
  }
  function openQuestion(c, i) { c.index = i; c.phase = 'question'; c.openedAt = Date.now(); }
  /** Ends the class: closes the network server and returns every learner's answers for the results. */
  function stop({ id } = {}) {
    if (!cls || (id && cls.id !== id)) return { ok: true, students: [] };
    const c = cls; cls = null;
    try { c.srv?.close(); c.srv?.closeAllConnections?.(); } catch { /* already closed */ }
    const students = [...c.students.values()].filter((s) => !s.removed && s.answers.size).map((s) => ({ ...studentRow(s),
      answers: [...s.answers.entries()].map(([qid, a]) => ({ qid, correct: a.correct, score: a.score, given: a.given, ...(a.correct === null ? { pending: true } : {}) })) }));
    log(`class ${c.code} ended`);
    return { ok: true, lessonId: c.lesson.id, title: c.lesson.title, mode: c.mode, started: c.started || c.created, students };
  }

  /* ---------------- the learners' side (on the local network) ---------------- */
  const HEAD = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cross-origin-resource-policy': 'same-origin' };
  const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  function reply(res, status, body, type = 'application/json', extra = {}) {
    res.writeHead(status, { ...HEAD, 'content-type': type, ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  /** Counts a request from an address in a 60-second window; false once it is over the limit. */
  function allow(c, key, max) {
    const now = Date.now(); let h = c.hits.get(key); if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; c.hits.set(key, h); }
    if (c.hits.size > 20000) c.hits.clear();
    return ++h.n <= max;
  }
  async function readJSON(req) {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw Object.assign(new Error('JSON only'), { status: 415 });
    const chunks = []; let size = 0;
    for await (const ch of req) { size += ch.length; if (size > MAX_BODY) throw Object.assign(new Error('Too large'), { status: 413 }); chunks.push(ch); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Bad JSON'), { status: 400 }); }
  }
  const page = (c) => `<!DOCTYPE html><html lang="${c.course.lang.replace(/[^\w-]/g, '')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Join the class</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><noscript>This class needs JavaScript turned on.</noscript><script type="module" src="app.js"></script></body></html>`;

  async function handle(req, res) {
    const c = cls; if (!c) return reply(res, 410, 'The class has ended.', 'text/plain; charset=utf-8');
    if (!HOST_OK.test(req.headers.host || '')) return reply(res, 421, 'Open the class with the address your teacher gave you.', 'text/plain; charset=utf-8');
    const ip = req.socket.remoteAddress || '?';
    const url = new URL(req.url, 'http://x'); const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] !== c.code) { if (!allow(c, 'bad:' + ip, 40)) return reply(res, 429, 'Too many requests', 'text/plain'); return reply(res, 404, 'Not found. Check the address your teacher gave you.', 'text/plain; charset=utf-8'); }
    if (!allow(c, 'all:' + ip, 3000)) return reply(res, 429, { error: 'Too many requests. Wait a moment.' });
    const rest = parts.slice(1).join('/');
    if (req.method === 'GET') {
      if (!rest) { if (!url.pathname.endsWith('/')) return reply(res, 301, '', 'text/plain', { location: `/${c.code}/` }); return reply(res, 200, page(c), 'text/html; charset=utf-8', { 'content-security-policy': PAGE_CSP }); }
      if (Object.hasOwn(files, rest)) return reply(res, 200, files[rest], rest.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', { 'content-security-policy': PAGE_CSP });
      if (parts[1] === 'm' && parts.length === 3) { const m = c.media.get(parts[2]); if (m) return reply(res, 200, m.buf, m.mime, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'cache-control': 'private, max-age=3600' }); }
      return reply(res, 404, 'Not found', 'text/plain');
    }
    if (req.method !== 'POST' || parts[1] !== 'api' || parts.length !== 3) return reply(res, 405, 'Not allowed', 'text/plain');
    const origin = req.headers.origin; if (origin && origin !== `http://${req.headers.host}`) return reply(res, 403, { error: 'Wrong origin' });
    let body; try { body = await readJSON(req); } catch (e) { return reply(res, e.status || 400, { error: e.message }); }
    const op = parts[2];
    if (op === 'join') {
      if (!allow(c, 'join:' + ip, 60)) return reply(res, 429, { error: 'Too many tries. Wait a minute.' });
      if (c.locked) return reply(res, 403, { error: 'The class is closed to new learners. Ask your teacher.' });
      if (c.phase === 'end') return reply(res, 403, { error: 'The class has finished.' });
      if ([...c.students.values()].filter((s) => !s.removed).length >= MAX_STUDENTS) return reply(res, 403, { error: 'The class is full.' });
      let name = clean(body.name, 40); if (!name) return reply(res, 400, { error: 'Type your name.' });
      const taken = new Set([...c.students.values()].map((s) => s.name.toLowerCase())); let n = 2; const base = name;
      while (taken.has(name.toLowerCase())) name = `${base.slice(0, 36)} ${n++}`;
      const s = { id: 's' + crypto.randomBytes(5).toString('hex'), key: crypto.randomBytes(18).toString('hex'), name, seed: rand32(), joined: Date.now(), last: Date.now(), began: 0, finished: 0, removed: false, answers: new Map(), points: 0 };
      c.students.set(s.id, s); log(`class ${c.code}: ${c.students.size} joined`);
      return reply(res, 200, { sid: s.id, key: s.key, name: s.name, mode: c.mode, course: c.course, lesson: { title: c.lesson.title, total: c.questions.length } });
    }
    const s = c.students.get(String(body.sid || '')); if (!s || !eq(String(body.key || ''), s.key)) return reply(res, 401, { error: 'Join the class again.', rejoin: true });
    if (s.removed) return reply(res, 403, { error: 'Your teacher removed you from the class.', removed: true });
    if (!allow(c, 'op:' + s.id, 400)) return reply(res, 429, { error: 'Too many requests. Wait a moment.' });
    s.last = Date.now();
    const pub = (q) => Q.publicQuestion(q, Q.rng((s.seed ^ hash(q.id)) >>> 0));
    if (op === 'state') {
      const out = { phase: c.phase, mode: c.mode, total: c.questions.length, finished: !!s.finished };
      if (c.mode === 'together' && (c.phase === 'question' || c.phase === 'reveal')) {
        const q = c.questions[c.index]; const mine = s.answers.get(q.id);
        Object.assign(out, { index: c.index, question: pub(q), answered: !!mine, result: mine ? mine.result : null, reveal: c.phase === 'reveal' ? { expected: Q.expectedText(q), right: mine?.correct === true } : null, points: s.points });
      }
      if (c.phase === 'end') { const board = ranking(c); Object.assign(out, { points: s.points, rank: board.findIndex((x) => x.id === s.id) + 1, of: board.length, top: board.slice(0, 3).map((x) => ({ name: x.name, points: x.points })), me: studentRow(s) }); }
      return reply(res, 200, out);
    }
    if (op === 'lesson') {
      if (c.mode !== 'self' || c.phase !== 'running') return reply(res, 409, { error: 'The class has not started yet.' });
      if (!s.began) s.began = Date.now();
      let qs = c.questions.map(pub); if (c.lesson.settings.shuffle) qs = Q.shuffle(qs, Q.rng(s.seed));
      return reply(res, 200, { lesson: { id: c.lesson.id, title: c.lesson.title, settings: { mode: 'practice', retry: false, shuffle: false, shuffleChoices: c.lesson.settings.shuffleChoices, showAnswers: 'end' }, questions: qs }, done: [...s.answers.keys()] });
    }
    if (op === 'answer') {
      const q = c.byId.get(String(body.qid || '')); if (!q) return reply(res, 404, { error: 'No such question.' });
      const had = s.answers.get(q.id); if (had) return reply(res, 200, had.result); // one answer each: the first one counts
      if (c.mode === 'self' && c.phase !== 'running') return reply(res, 409, { error: c.phase === 'end' ? 'The class has finished.' : 'The class has not started yet.' });
      if (c.mode === 'together' && (c.phase !== 'question' || c.questions[c.index] !== q)) return reply(res, 409, { error: 'Too late: this question is closed.', closed: true });
      let res0; try { res0 = Q.check(q, body.response, { lang: c.course.target || c.course.lang }); } catch { res0 = { correct: false, score: 0, note: null, expected: Q.expectedText(q) }; }
      const score = res0.correct === null ? 0 : Math.max(0, Math.min(1, +res0.score || (res0.correct ? 1 : 0)));
      const points = c.mode === 'together' ? pointsFor({ correct: res0.correct, score }, Date.now() - c.openedAt) : 0;
      s.points += points;
      const result = { ...res0, points };
      s.answers.set(q.id, { correct: res0.correct, score, points: q.points ?? 1, raw: rawOf(q, body.response), given: givenText(q, body.response).slice(0, 2000), at: Date.now(), result });
      return reply(res, 200, result);
    }
    if (op === 'finish') {
      if (!s.finished && s.answers.size) s.finished = Date.now();
      return reply(res, 200, { me: studentRow(s) });
    }
    return reply(res, 404, { error: 'Unknown request' });
  }
  /** What to count for the teacher's answer bars (choice ids, or true/false). */
  function rawOf(q, r) {
    if (q.type === 'truefalse') return r === true || r === 'true' ? 'true' : 'false';
    if (q.type === 'choice' || q.type === 'multi') return (Array.isArray(r) ? r : [r]).map(String).filter((id) => q.choices.some((c) => c.id === id)).slice(0, 20);
    return [];
  }
  const ranking = (c) => [...c.students.values()].filter((s) => !s.removed).map(studentRow).sort((a, b) => b.points - a.points || b.score - a.score || a.ms - b.ms);
  const hash = (str) => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  return { start, poll, control, stop, get running() { return !!cls; } };
}
