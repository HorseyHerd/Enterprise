// Active AI learning. Now and then, right after you use an AI tool, Enterprise asks one short, optional question
// about how you like that tool to help (for example: sharper or softer selection edges). Your answer only changes
// how AI helps from then on: the defaults it suggests, how it writes or explains. It never edits your work by itself.
//
// How it decides to ask: apps report what just happened (learn.signal('photo.ai-select')). A question is asked only
// when it is about the app you are in, after the related AI tool was used, when nothing else is going on (no dialog,
// menu, drag or typing), and rarely: never twice for the same thing once answered, at most a few per session, minutes
// apart. Ignoring or dismissing is fine. You can turn questions off on the card or in Settings → General.
import { h, injectCSS } from './dom.js';
import { icon } from './icons.js';
import { button, iconBtn, toast } from './ui.js';
import { settings } from './settings.js';
import { bus } from './bus.js';

/**
 * The questions. after: the event (and how many times it must have happened) that makes the question relevant.
 * app: where it may be asked ('*' = anywhere). context(v): what an AI assistant should know (sent with chat requests).
 */
export const QUESTIONS = [
  {
    id: 'photo.selectEdges', app: 'photo', label: 'Edges of AI selections (Photo)', after: { event: 'photo.ai-select', count: 2 },
    text: 'When AI Select picks something, how should its edges look?',
    options: [{ value: 'sharp', label: 'Sharper' }, { value: 'natural', label: 'As they are' }, { value: 'soft', label: 'Softer' }],
    why: 'This sets how AI Select draws edges from now on. Your current selection stays as it is.',
    learned: (v) => ({ sharp: 'AI Select will draw sharper edges.', natural: 'AI Select will keep natural edges.', soft: 'AI Select will draw softer edges.' })[v],
    context: (v) => `For photo selections they prefer ${{ sharp: 'sharper', natural: 'natural', soft: 'softer' }[v]} edges.`,
  },
  {
    id: 'video.voiceoverSound', app: 'video', label: 'Video sound under a voiceover', after: { event: 'video.voiceover', count: 1 },
    text: 'When you add a voiceover, what should happen to the video’s own sound?',
    options: [{ value: 'keep', label: 'Keep it' }, { value: 'lower', label: 'Make it quieter' }, { value: 'mute', label: 'Mute it' }],
    why: 'Next time you record or generate a voiceover, this will be the suggested choice. This video doesn’t change.',
    learned: (v) => ({ keep: 'Voiceovers will suggest keeping the video’s sound.', lower: 'Voiceovers will suggest making the video quieter.', mute: 'Voiceovers will suggest muting the video.' })[v],
    context: (v) => `Under a voiceover they like to ${{ keep: 'keep the video’s own sound', lower: 'make the video’s own sound quieter', mute: 'mute the video’s own sound' }[v]}.`,
  },
  {
    id: 'effects.aiLook', app: 'effects', label: 'Strength of new AI effects (Effects)', after: { event: 'effects.ai-effect', count: 1 },
    text: 'For AI effects like background blur or color pop, what look do you usually go for?',
    options: [{ value: 'subtle', label: 'Subtle' }, { value: 'balanced', label: 'Balanced' }, { value: 'strong', label: 'Strong' }],
    why: 'New AI effects will start at that strength. The effect you just added stays as it is.',
    learned: (v) => `New AI effects will start ${{ subtle: 'subtle', balanced: 'balanced', strong: 'strong' }[v]}.`,
    context: (v) => `For video effects they usually like a ${v} look.`,
  },
  {
    id: 'writings.tone', app: 'writings', label: 'Tone of AI writing suggestions', after: { event: 'writings.suggestion-used', count: 1 },
    text: 'When AI suggests text, how should it sound?',
    options: [{ value: 'mine', label: 'Like my writing' }, { value: 'formal', label: 'More formal' }, { value: 'casual', label: 'More casual' }, { value: 'simple', label: 'Short and simple' }],
    why: 'Future suggestions will follow this. Your document doesn’t change.',
    learned: (v) => ({ mine: 'Suggestions will match your own voice.', formal: 'Suggestions will be more formal.', casual: 'Suggestions will be more casual.', simple: 'Suggestions will be short and simple.' })[v],
    context: (v) => ({ mine: 'When suggesting text, match the voice of their own writing.', formal: 'When suggesting text, use a more formal tone.', casual: 'When suggesting text, use a relaxed, casual tone.', simple: 'When suggesting text, use short sentences and plain words.' })[v],
  },
  {
    id: 'code.explain', app: 'code', label: 'How much AI explains code changes', after: { event: 'ai.change', count: 1 },
    text: 'When AI changes your code, how much should it explain?',
    options: [{ value: 'brief', label: 'Just the change' }, { value: 'short', label: 'A short why' }, { value: 'teach', label: 'Teach me as it goes' }],
    why: 'The AI will explain its next changes this way.',
    learned: (v) => ({ brief: 'Code changes will come with a one-line summary.', short: 'Code changes will come with a short why.', teach: 'Code changes will be explained step by step.' })[v],
    context: (v) => ({ brief: 'After changing code, describe the change in one sentence, without a long explanation.', short: 'After changing code, add a short explanation of why.', teach: 'After changing code, explain what changed and why in simple terms, like a patient teacher, and point out what they can learn from it.' })[v],
  },
  {
    id: 'music.tuneStyle', app: 'music', label: 'Autotune sound (Music)', after: { event: 'music.autotune', count: 1 },
    text: 'Which autotune sound do you usually go for?',
    options: [{ value: 'natural', label: 'Natural' }, { value: 'pop', label: 'Pop' }, { value: 'robot', label: 'Hard tune (robot)' }],
    why: 'The autotune window will start on that sound next time. The clip you just tuned stays as it is.',
    learned: (v) => `Autotune will start on ${{ natural: 'Natural', pop: 'Pop', robot: 'Hard tune' }[v]}.`,
    context: (v) => `For autotune they usually like a ${{ natural: 'natural, gentle', pop: 'clear pop', robot: 'hard-tuned, robotic' }[v]} sound.`,
  },
  {
    id: 'presents.slideText', app: 'presents', label: 'Text on slides AI drafts (Presents)', after: { event: 'presents.ai-deck', count: 1 },
    text: 'When AI drafts slides for you, how much text should a slide have?',
    options: [{ value: 'few', label: 'Just a few words' }, { value: 'points', label: 'Short points' }, { value: 'full', label: 'Full sentences' }],
    why: 'The next drafts will follow this. This deck stays as it is.',
    learned: (v) => ({ few: 'Drafted slides will have just a few words.', points: 'Drafted slides will have short points.', full: 'Drafted slides will use full sentences.' })[v],
    context: (v) => ({ few: 'On slides they like very little text: a few words per slide.', points: 'On slides they like 3-5 short bullet points.', full: 'On slides they like complete sentences that explain each idea.' })[v],
  },
  {
    id: 'design.headlineTone', app: 'design', label: 'Headline ideas (Design)', after: { event: 'design.headlines', count: 1 },
    text: 'When I suggest headlines for your designs, what style do you like?',
    options: [{ value: 'punchy', label: 'Short and punchy' }, { value: 'friendly', label: 'Warm and friendly' }, { value: 'professional', label: 'Clear and professional' }, { value: 'playful', label: 'Playful and fun' }],
    why: 'Headline ideas will lean this way. Your designs stay as they are.',
    learned: (v) => ({ punchy: 'Headline ideas will be short and punchy.', friendly: 'Headline ideas will be warm and friendly.', professional: 'Headline ideas will be clear and professional.', playful: 'Headline ideas will be playful and fun.' })[v],
    context: (v) => ({ punchy: 'For design headlines they like short, punchy wording.', friendly: 'For design headlines they like warm, friendly wording.', professional: 'For design headlines they like clear, professional wording.', playful: 'For design headlines they like playful, fun wording.' })[v],
  },
  {
    id: 'pdf.signDate', app: 'pdf', label: 'Date next to signatures (PDF)', after: { event: 'pdf.sign', count: 1 },
    text: 'When you sign a PDF, should I put today’s date next to your signature?',
    options: [{ value: 'yes', label: 'Yes, add the date' }, { value: 'no', label: 'No, just the signature' }],
    why: 'Next time you sign, the date goes in next to your signature (or not). You can move or delete it like any text. This signature stays as it is.',
    learned: (v) => ({ yes: 'Today’s date will be added next to your signatures.', no: 'Signatures will go in without a date.' })[v],
    context: (v) => ({ yes: 'When they sign PDFs they like today’s date added next to the signature.', no: 'When they sign PDFs they want only the signature, without a date.' })[v],
  },
  {
    id: 'plan.hideOldDone', app: 'plan', label: 'Older finished tasks (Plan)', after: { event: 'plan.done', count: 8 },
    text: 'Finished tasks are piling up in your done column. Should I tuck away the ones finished more than a week ago?',
    options: [{ value: 'yes', label: 'Yes, hide older ones' }, { value: 'no', label: 'No, show them all' }],
    why: 'Boards will show recently finished tasks and a “Show older finished tasks” button for the rest. Nothing is deleted.',
    learned: (v) => ({ yes: 'Tasks finished over a week ago will be tucked away on boards.', no: 'Boards will show every finished task.' })[v],
    context: (v) => ({ yes: 'On Plan boards they prefer older finished tasks hidden.', no: 'On Plan boards they want to see every finished task.' })[v],
  },
  {
    id: 'diagrams.detail', app: 'diagrams', label: 'Detail in AI-drawn diagrams (Diagrams)', after: { event: 'diagrams.draw', count: 1 },
    text: 'When AI drafts a diagram for you, how much should it put in?',
    options: [{ value: 'brief', label: 'Just the main steps' }, { value: 'balanced', label: 'A balance' }, { value: 'detailed', label: 'Lots of detail' }],
    why: 'The next diagrams AI drafts will have about that many steps or topics. This diagram stays as it is.',
    learned: (v) => ({ brief: 'AI drafts will keep to the main steps.', balanced: 'AI drafts will be balanced.', detailed: 'AI drafts will go into detail.' })[v],
    context: (v) => ({ brief: 'When drawing diagrams for them, keep to the main steps (few shapes).', balanced: 'When drawing diagrams for them, use a moderate number of steps.', detailed: 'When drawing diagrams for them, include detailed steps and branches.' })[v],
  },
  {
    id: 'data.labels', app: 'data', label: 'Numbers on new charts (Data)', after: { event: 'data.chart', count: 3 },
    text: 'Should new charts show their numbers on the bars and lines?',
    options: [{ value: 'auto', label: 'Where they fit' }, { value: 'all', label: 'On every one' }, { value: 'none', label: 'No numbers' }],
    why: 'New charts will start that way, and each chart can still change it under Value labels. Charts you already made stay as they are.',
    learned: (v) => ({ auto: 'New charts will show numbers where they fit.', all: 'New charts will show a number on every bar and point.', none: 'New charts will start without numbers on them.' })[v],
    context: (v) => ({ auto: 'On charts they make in Data, numbers on the marks only where they fit.', all: 'On charts they make in Data, they like a number on every bar and point.', none: 'On charts they make in Data, they prefer no numbers on the marks (axes only).' })[v],
  },
  {
    id: 'floorplan.amount', app: 'floorplan', label: 'How full suggested rooms are (Floor Plan)', after: { event: 'floorplan.furnish', count: 2 },
    text: 'When AI suggests furniture for a room, how much should it put in?',
    options: [{ value: 'essentials', label: 'Just the essentials' }, { value: 'balanced', label: 'A comfortable amount' }, { value: 'full', label: 'Plants and extras too' }],
    why: 'The next furniture suggestions will have about that much in them. Rooms you have already furnished stay as they are.',
    learned: (v) => ({ essentials: 'Suggestions will keep to the furniture a room needs, without rugs or plants.', balanced: 'Suggestions will furnish rooms comfortably.', full: 'Suggestions will add plants and extras where they fit.' })[v],
    context: (v) => ({ essentials: 'When furnishing floor plans for them, keep to the furniture a room needs (no rugs, plants or decor).', balanced: 'When furnishing floor plans for them, use a comfortable amount of furniture.', full: 'When furnishing floor plans for them, they like rooms fully furnished, with plants and extras.' })[v],
  },
  {
    id: '3d.renderLook', app: '3d', label: 'Look of new scenes (3D)', after: { event: '3d.render', count: 2 },
    text: 'When you render in 3D, what look do you usually want?',
    options: [{ value: 'clean', label: 'Clean' }, { value: 'natural', label: 'Natural' }, { value: 'cinematic', label: 'Cinematic' }],
    why: 'New scenes will start with that look, and you can change it any time on the Render tab. This scene stays as it is.',
    learned: (v) => ({ clean: 'New scenes will start clean, without contact shadows.', natural: 'New scenes will start with soft contact shadows.', cinematic: 'New scenes will start with contact shadows and depth of field.' })[v],
    context: (v) => `For 3D renders they like a ${{ clean: 'clean, simple', natural: 'natural', cinematic: 'cinematic (depth of field)' }[v]} look.`,
  },
  {
    id: 'ai.answerLength', app: '*', label: 'Length of AI answers', after: { event: 'ai.reply', count: 3 },
    text: 'Do you like my answers short or detailed?',
    options: [{ value: 'short', label: 'Short' }, { value: 'detailed', label: 'Detailed' }, { value: 'depends', label: 'Depends on the question' }],
    why: 'Answers will follow this from now on.',
    learned: (v) => ({ short: 'Answers will be short.', detailed: 'Answers will be detailed.', depends: 'Answer length will match the question.' })[v],
    context: (v) => ({ short: 'Keep answers short unless they ask for more.', detailed: 'They like thorough, detailed answers.', depends: 'Match the length of answers to the question.' })[v],
  },
];
const byId = new Map(QUESTIONS.map((q) => [q.id, q]));

/** What keeps questions rare (exported so tests can relax it). */
export const LEARN_LIMITS = {
  gapMs: 8 * 60e3,        // at least this long between two questions
  perSession: 3,          // at most this many questions per launch
  warmupMs: 60e3,         // none in the first minute after Enterprise starts
  showDelayMs: 1200,      // let the result of what you just did settle first
  ignoreMs: 45e3,         // an unanswered card fades away after this
  snoozeDays: 30,         // "Not now": not asked again for this long
  ignoredRetryDays: 3,    // a card that faded away unanswered may come back after this…
  maxIgnored: 2,          // …at most this many times
};

const KEY = 'learn.state'; // {answers: {id: {v, at}}, counts: {event: n}, asked: {id: {lastShown, ignored, snoozedUntil}}, lastShown}
const state = () => { const s = settings.get(KEY) || {}; return { answers: {}, counts: {}, asked: {}, lastShown: 0, ...s }; };
const save = (s) => settings.set(KEY, s);
const started = Date.now();
let sessionShown = 0, currentApp = null, card = null, lastKey = 0, pointerDown = false; const busyChecks = new Set();
const appNow = () => document.querySelector('.app-view.active')?.dataset.app || currentApp;
bus.on('app:shown', (id) => { currentApp = id; if (card && card.q.app !== '*' && card.q.app !== id) (card.done ? closeCard() : ignored(card.q)); });
if (typeof window !== 'undefined') {
  addEventListener('keydown', (e) => { if (!card?.el.contains(e.target)) lastKey = Date.now(); }, true);
  addEventListener('pointerdown', () => { pointerDown = true; }, true);
  addEventListener('pointerup', () => { pointerDown = false; }, true);
  addEventListener('pointercancel', () => { pointerDown = false; }, true);
}

export const learn = {
  enabled: () => settings.get('learn.ask', true) !== false,
  setEnabled(v) { settings.set('learn.ask', !!v); if (!v) closeCard(); },
  /** The answer the user gave to a question, or fallback. */
  pref(id, fallback = null) { return state().answers[id]?.v ?? fallback; },
  /** Set or clear (null) an answer, e.g. from Settings. */
  set(id, v) { const s = state(); if (v == null || v === '') delete s.answers[id]; else s.answers[id] = { v, at: Date.now() }; save(s); bus.emit('learn:changed', { id, v }); },
  forgetAll() { save({ answers: {}, counts: {}, asked: {}, lastShown: 0 }); bus.emit('learn:changed', {}); },
  answered() { const s = state(); return QUESTIONS.filter((q) => s.answers[q.id]); },
  /** Report that something happened which a question may be about (after an AI tool was used…). */
  signal(event) {
    const s = state(); s.counts[event] = (s.counts[event] || 0) + 1; save(s);
    if (!learn.enabled() || card) return;
    const app = appNow(); const q = QUESTIONS.find((x) => x.after.event === event && s.counts[event] >= x.after.count && (x.app === '*' || x.app === app) && askable(x, s));
    if (q) setTimeout(() => tryShow(q, 0), LEARN_LIMITS.showDelayMs);
  },
  /** The sentence for an AI prompt that one answer stands for ('' if not answered). */
  note(id) { const q = byId.get(id); const v = learn.pref(id); return q && v != null ? q.context(v) || '' : ''; },
  /** For an AI system prompt: what the user told Enterprise about how they like to work ('' if nothing yet). */
  context() {
    const s = state(); const lines = QUESTIONS.filter((q) => s.answers[q.id] && q.context).map((q) => '- ' + q.context(s.answers[q.id].v)).filter((l) => l.length > 2);
    return lines.length ? 'What the user told Enterprise about how they like to work (follow it when it applies):\n' + lines.join('\n') : '';
  },
  /** Apps can say when they are in the middle of something (playing a video…): no question then. Returns a function that stops it. */
  busyWhen(fn) { busyChecks.add(fn); return () => busyChecks.delete(fn); },
  /** The question being shown now, if any (for tests and the status bar). */
  get showing() { return card?.q.id || null; },
};

function askable(q, s, now = Date.now()) {
  if (s.answers[q.id]) return false;
  const a = s.asked[q.id] || {};
  if (a.snoozedUntil && now < a.snoozedUntil) return false;
  if ((a.ignored || 0) >= LEARN_LIMITS.maxIgnored) return false;
  if (a.ignored && a.lastShown && now - a.lastShown < LEARN_LIMITS.ignoredRetryDays * 864e5) return false;
  if (sessionShown >= LEARN_LIMITS.perSession) return false;
  if (now - (s.lastShown || 0) < LEARN_LIMITS.gapMs) return false;
  return now - started >= LEARN_LIMITS.warmupMs;
}
/** Something is going on (a dialog or menu is open, a drag, typing): not the moment for a question. */
function busy() {
  return document.hidden || pointerDown || Date.now() - lastKey < 2500 || !!document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop, .menu, .popover')
    || [...busyChecks].some((f) => { try { return f(); } catch { return false; } });
}
function tryShow(q, tries) {
  if (card || !learn.enabled() || (q.app !== '*' && q.app !== appNow()) || !askable(q, state())) return;
  if (busy()) { if (tries < 20) setTimeout(() => tryShow(q, tries + 1), 1500); return; } // the moment passed: it can come up another time
  show(q);
}

function show(q) {
  injectCSS('ai-questions', CSS);
  const s = state(); const a = (s.asked[q.id] ||= {}); a.lastShown = s.lastShown = Date.now(); save(s); sessionShown++;
  const el = h('div.learn-card', { role: 'region', 'aria-label': 'A quick question from Enterprise AI' },
    h('div.learn-head', icon('sparkles', 14), h('span.learn-title', 'Quick question'), h('span.learn-dim', 'optional'), h('div.spacer'), closeBtn()),
    h('div.learn-q', q.text),
    h('div.learn-opts', q.options.map((o) => button({ label: o.label, size: 'sm', onClick: () => answer(q, o) }))),
    h('div.learn-why', q.why),
    h('div.learn-foot',
      h('button.learn-link', { type: 'button', onclick: () => snooze(q) }, 'Not now'),
      h('span.learn-dim', '·'),
      h('button.learn-link', { type: 'button', onclick: () => { learn.setEnabled(false); toast('Okay, no more questions. You can turn them back on in Settings → General.', { ms: 6000 }); } }, 'Don’t ask questions')));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); dismiss(); } });
  // Stays while the pointer is on it; fades away by itself if you carry on without answering.
  el.addEventListener('pointerenter', () => { if (card?.el === el) clearTimeout(card.timer); });
  el.addEventListener('pointerleave', () => {
    if (card?.el !== el) return; clearTimeout(card.timer);
    card.timer = card.done ? setTimeout(closeCard, 2500) : setTimeout(() => ignored(q), LEARN_LIMITS.ignoreMs / 2);
  });
  document.body.append(el);
  // Toasts sit in the same corner: keep them just above the card.
  const ro = new ResizeObserver(() => document.body.style.setProperty('--learn-h', el.offsetHeight + 'px')); ro.observe(el);
  document.body.classList.add('learn-open');
  card = { el, q, ro, timer: setTimeout(() => ignored(q), LEARN_LIMITS.ignoreMs) };
  bus.emit('learn:asked', q.id);
}
function answer(q, o) {
  learn.set(q.id, o.value);
  if (!card) return; const el = card.el; clearTimeout(card.timer); card.done = true;
  const open = () => { closeCard(); import('./shell.js').then(({ shell }) => shell.openSettings('general')); };
  el.replaceChildren(h('div.learn-done', icon('circle-check', 16), h('div.learn-grow', h('div', 'Got it. ' + (q.learned?.(o.value) || '')), h('div.learn-why', 'Change it any time in ', h('button.learn-link', { type: 'button', onclick: open }, 'Settings → General'), '.')), closeBtn()));
  card.timer = setTimeout(() => { if (card?.el === el) closeCard(); }, 4500);
}
const closeBtn = () => { const b = iconBtn('x', 'Close', () => dismiss(), { size: 'sm' }); b.classList.add('learn-x'); return b; };
/** × or Esc: before answering it means "not now"; after, it just closes. */
function dismiss() { if (!card) return; if (card.done) closeCard(); else snooze(card.q); }
function snooze(q) { const s = state(); (s.asked[q.id] ||= {}).snoozedUntil = Date.now() + LEARN_LIMITS.snoozeDays * 864e5; save(s); closeCard(); }
function ignored(q) {
  const s = state(); if (!s.answers[q.id]) { const a = (s.asked[q.id] ||= {}); a.ignored = (a.ignored || 0) + 1; save(s); }
  closeCard();
}
function closeCard() {
  if (!card) return; const { el, ro } = card; clearTimeout(card.timer); ro?.disconnect(); card = null;
  document.body.classList.remove('learn-open');
  el.classList.add('out'); setTimeout(() => el.remove(), 220);
}

const CSS = `
.learn-card { position: fixed; right: 16px; bottom: calc(var(--status-h, 26px) + 14px); z-index: 800; width: min(380px, calc(100vw - var(--dock-w, 68px) - 32px));
  background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: var(--shadow); padding: 10px 12px 9px; display: flex; flex-direction: column; gap: 7px;
  animation: learn-in .18s ease-out; font-size: 13px; }
.learn-card.out { opacity: 0; transform: translateY(6px); transition: opacity .2s, transform .2s; }
@keyframes learn-in { from { opacity: 0; transform: translateY(8px); } }
.learn-head { display: flex; align-items: center; gap: 6px; color: var(--accent); font-size: 12px; font-weight: 600; margin-right: -6px; }
.learn-head .spacer { flex: 1; }
.learn-dim { color: var(--text-3); font-weight: 400; }
.learn-q { font-weight: 600; font-size: 13.5px; line-height: 1.35; color: var(--text); }
.learn-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.learn-why { color: var(--text-2); font-size: 11.5px; line-height: 1.4; }
.learn-foot { display: flex; align-items: center; gap: 6px; font-size: 11.5px; }
.learn-link { background: none; border: 0; padding: 0; color: var(--text-2); cursor: pointer; font: inherit; text-decoration: underline; text-underline-offset: 2px; }
.learn-link:hover { color: var(--text); }
.learn-done { display: flex; gap: 8px; align-items: flex-start; color: var(--text); }
.learn-done > svg { color: var(--ok); flex: none; margin-top: 1px; }
.learn-grow { flex: 1; min-width: 0; }
.learn-done .learn-x { margin: -4px -6px 0 0; }
body.learn-open .toasts { bottom: calc(40px + var(--learn-h, 0px) + 10px); } /* toasts stack above the card */
@media (max-width: 760px) { .learn-card { right: 12px; bottom: 70px; } }
`;
