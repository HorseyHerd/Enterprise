// Keeps every AI request inside the model's memory (its context window) so long chats keep working,
// and turns provider errors into plain language. Used by ai.chat for every engine.
//
// The rules, in order of preference:
//  1. If the whole conversation fits, send it unchanged (append-only, which keeps prompt caches warm
//     and lets providers that check their own earlier output accept it).
//  2. Otherwise shorten earlier turns: long tool output, big tool arguments, pictures and long replies.
//  3. Then leave out the oldest turns, a whole turn at a time, so a tool call never loses its result.
//  4. Only as a last resort shorten the current turn itself.

const IMAGE_TOKENS = 1500;
const NOTE = 'Note: earlier parts of this conversation were shortened or left out so it fits in your memory. If the user refers to something you cannot see, ask them to repeat it.';

/** Rough token count. English is about 4 characters per token, code a little less, and CJK text about 1 character per token. */
export function estimateText(s) {
  if (!s) return 0;
  s = String(s); let non = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) non++;
  return Math.ceil((s.length - non) / 3.6 + non * 1.1);
}

export function estimateMessage(m) {
  let t = 6;
  if (m.role === 'assistant' && m._raw?.anthropic) {
    for (const b of m._raw.anthropic) t += estimateText(b.text || b.thinking || '') + (b.input ? estimateText(JSON.stringify(b.input)) : 0) + 4;
    return t;
  }
  if (m.role === 'assistant' && m._raw?.gemini) {
    for (const p of m._raw.gemini) t += estimateText(p.text || '') + (p.functionCall ? estimateText(JSON.stringify(p.functionCall.args || {})) : 0) + 4;
    return t;
  }
  if (Array.isArray(m.content)) for (const p of m.content) t += p.type === 'image' ? IMAGE_TOKENS : estimateText(p.text);
  else t += estimateText(m.content);
  for (const c of m.tool_calls || []) t += 8 + estimateText(JSON.stringify(c.args || {}));
  return t;
}

/** How many tokens of conversation (system prompt included) to send to an engine. */
export function inputBudget(engine, conf = {}, localInfo = null) {
  const pid = engine.provider;
  const userCtx = +conf.context || 0; // set in Settings for Ollama, LM Studio and custom servers
  if (pid === 'local') {
    // The built-in engine re-fits the history with exact token counts, so this only keeps requests small.
    const ctx = localInfo?.context || 16384;
    return Math.max(1500, ctx - Math.min(4096, Math.max(512, Math.floor(ctx * 0.25))));
  }
  if (pid === 'ollama' || pid === 'lmstudio' || pid === 'custom') {
    const ctx = userCtx || (pid === 'custom' ? 8192 : 4096); // both apps load models with 4096 tokens unless you change it
    return Math.max(1200, ctx - Math.min(1024, Math.floor(ctx * 0.25)));
  }
  if (userCtx) return Math.max(2000, userCtx - Math.min(8000, Math.floor(userCtx * 0.2)));
  const m = String(engine.model || '').toLowerCase();
  switch (pid) {
    case 'anthropic': return 180000; // models hold far more; this keeps long chats quick and affordable
    case 'openai': return /gpt-4o|gpt-4-turbo|o1-mini/.test(m) ? 100000 : 120000;
    case 'gemini': return 200000;
    case 'groq': return /8b|instant/.test(m) ? 5000 : 9000; // free tier caps tokens per minute; a bigger request is refused outright
    case 'deepseek': return 56000;
    case 'xai': return 100000;
    case 'mistral': case 'openrouter': case 'together': return 28000;
    default: return 24000;
  }
}

/** The most characters one tool result may keep when it is created (bigger results are cut in the middle). */
export function toolResultCap(budget) { return Math.round(Math.max(2000, Math.min(60000, budget * 0.25 * 3.6))); }

/** Cut the middle out of long text, keeping its start and end. */
export function clip(text, max) {
  text = String(text ?? '');
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.7), tail = Math.max(0, max - head);
  return text.slice(0, head) + `\n…[${text.length - head - tail} characters left out]…\n` + (tail ? text.slice(text.length - tail) : '');
}

const isToolResults = (m) => m.role === 'tool' || m._toolResults || (m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('Tool results:\n'));
const isRealUser = (m) => m.role === 'user' && !isToolResults(m);

function shrinkValue(v, max) {
  if (typeof v === 'string') return clip(v, max);
  if (Array.isArray(v)) return v.length > 40 ? [...v.slice(0, 40).map((x) => shrinkValue(x, max)), `…${v.length - 40} more`] : v.map((x) => shrinkValue(x, max));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = shrinkValue(x, max); return o; }
  return v;
}
const shrinkToolBlocks = (text, max) => String(text || '').replace(/(<tool\s+name="[\w.-]+"\s*>)([\s\S]*?)(<\/tool>)/g, (all, a, body, b) => body.length > max ? a + clip(body, max) + b : all);

/** A shortened copy of an earlier message. Raw provider blocks are dropped (with any thinking in them) because they no longer match what the model first saw. */
function compactOld(m, { textMax = 3000, toolMax = 1200, argMax = 300 } = {}) {
  if (m.role === 'tool') return { ...m, content: clip(m.content, toolMax) };
  if (isToolResults(m)) return { ...m, content: clip(m.content, toolMax) };
  if (m.role === 'assistant') {
    const out = { role: 'assistant', content: shrinkToolBlocks(clip(typeof m.content === 'string' ? m.content : '', textMax), argMax) };
    if (m.tool_calls?.length) out.tool_calls = m.tool_calls.map((c) => ({ ...c, args: shrinkValue(c.args || {}, argMax) }));
    return out;
  }
  if (Array.isArray(m.content)) {
    const parts = m.content.map((p) => p.type === 'image' ? { type: 'text', text: '[an image the user shared earlier]' } : { ...p, text: clip(p.text, textMax * 2) });
    return { ...m, content: parts };
  }
  return { ...m, content: clip(m.content, textMax * 2) };
}

/**
 * Fit a conversation into `budget` tokens.
 * messages: Enterprise messages; runStart: index of the user message that started the current request.
 * Returns {system, messages, changed, tokens}.
 */
export function fitConversation({ system = '', messages, budget, runStart = messages.length - 1 }) {
  const sysTok = estimateText(system) + 8;
  const cost = messages.map(estimateMessage);
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);
  let total = sysTok + sum(cost);
  if (total <= budget || !messages.length) return { system, messages, changed: false, tokens: total };

  const noteTok = estimateText(NOTE) + 4;
  let msgs = messages.slice(); let costs = cost.slice();
  runStart = Math.max(0, Math.min(runStart, msgs.length - 1));
  while (runStart > 0 && !isRealUser(msgs[runStart])) runStart--; // the run begins at a real user message
  const fits = () => sysTok + noteTok + sum(costs) <= budget;

  // 2. Shorten earlier turns.
  for (let i = 0; i < runStart; i++) { msgs[i] = compactOld(msgs[i]); costs[i] = estimateMessage(msgs[i]); }
  if (!fits()) { // tighter still
    for (let i = 0; i < runStart; i++) { msgs[i] = compactOld(msgs[i], { textMax: 800, toolMax: 300, argMax: 120 }); costs[i] = estimateMessage(msgs[i]); }
  }
  // 3. Leave out the oldest turns, a whole turn at a time.
  while (!fits() && runStart > 0) {
    let end = 1; while (end < runStart && !isRealUser(msgs[end])) end++;
    msgs.splice(0, end); costs.splice(0, end); runStart -= end;
  }
  // 4. Shorten the current turn: older tool results of this run first, then its tool arguments, then everything.
  if (!fits()) {
    const lastResult = msgs.map(isToolResults).lastIndexOf(true);
    const room = Math.max(400, budget - sysTok - noteTok - sum(costs.filter((_, i) => !isToolResults(msgs[i]))));
    const results = msgs.map((m, i) => (isToolResults(m) ? i : -1)).filter((i) => i >= 0);
    // Cut every result of this run to an even share of the space left, the latest one getting twice as much.
    const share = Math.max(200, Math.floor((room * 3.6) / Math.max(1, results.length + 1)));
    for (const i of results) {
      const max = i === lastResult ? share * 2 : share;
      const m = msgs[i]; const c = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
      if (c.length > max) { msgs[i] = { ...m, content: clip(c, max) }; costs[i] = estimateMessage(msgs[i]); }
    }
  }
  if (!fits()) {
    const lastAssistant = msgs.map((m) => m.role === 'assistant').lastIndexOf(true);
    for (let i = runStart; i < msgs.length; i++) {
      if (msgs[i].role !== 'assistant' || i === lastAssistant) continue; // keep the newest step exactly as the model wrote it
      msgs[i] = compactOld(msgs[i], { textMax: 1500, toolMax: 600, argMax: 200 }); costs[i] = estimateMessage(msgs[i]);
    }
  }
  if (!fits()) { // the user's own message (or a picture) is bigger than the model's whole memory
    const i = runStart; const m = msgs[i];
    const left = Math.max(300, budget - sysTok - noteTok - (sum(costs) - costs[i]));
    const maxChars = Math.floor(left * 3.2);
    if (Array.isArray(m.content)) {
      let imgs = 0; const parts = [];
      for (const p of m.content) {
        if (p.type === 'image') { if ((imgs + 1) * IMAGE_TOKENS < left / 2) { imgs++; parts.push(p); } else parts.push({ type: 'text', text: '[image left out: too big for this model]' }); }
        else parts.push({ ...p, text: clip(p.text, maxChars - imgs * IMAGE_TOKENS * 3) });
      }
      msgs[i] = { ...m, content: parts };
    } else msgs[i] = { ...m, content: clip(m.content, maxChars) };
    costs[i] = estimateMessage(msgs[i]);
  }
  let sys = system;
  if (!fits()) { // last resort: the system prompt itself (app context first, it is at the end)
    const left = Math.max(400, budget - noteTok - sum(costs));
    sys = clip(system, Math.floor(left * 3.2));
  }
  // Never start with a reply or a tool result: some providers refuse that.
  while (msgs.length > 1 && !isRealUser(msgs[0])) { msgs.shift(); costs.shift(); }
  sys = (sys ? sys + '\n\n' : '') + NOTE;
  return { system: sys, messages: msgs, changed: true, tokens: estimateText(sys) + sum(costs) };
}

/* ---------- Errors ---------- */

const CONTEXT_RE = /context (length|window|size)|maximum context|context_length|too many tokens|prompt is too long|input is too long|too long for|longer than the (usable )?context|exceeds? (the )?(maximum|max|context|model)|reduce the (length|size)|token limit|input token count|request too large|payload too large|entity too large|context.{0,20}(full|overflow)|n_ctx|num_ctx|no sequences left|compress chat history|context shift|not enough (space|room)/i;
const RATE_RE = /rate.?limit|too many requests|quota|resource.?exhausted|tokens per (minute|day)|requests per (minute|day)|\b429\b/i;
const BUSY_RE = /overloaded|temporarily unavailable|service unavailable|server is busy|try again later|\b(502|503|504|529)\b/i;

/** 'context' | 'rate' | 'busy' | 'auth' | 'network' | 'other' */
export function classifyError(e) {
  const msg = String(e?.message || e || ''); const st = e?.status;
  if (st === 413 || CONTEXT_RE.test(msg)) return 'context';
  if (st === 401 || st === 403 || /api key|unauthori[sz]ed|authentication|permission/i.test(msg)) return 'auth';
  if (st === 429 || RATE_RE.test(msg)) return 'rate';
  if ((st >= 500 && st <= 599) || BUSY_RE.test(msg)) return 'busy';
  if (/failed to fetch|network|ECONNREFUSED|could not reach|load failed/i.test(msg)) return 'network';
  return 'other';
}

/** How long to wait before retrying a rate-limited or busy request (ms). */
export function retryDelay(e, attempt) {
  const hinted = +e?.retryAfter;
  if (hinted > 0) return Math.min(65000, Math.max(1000, hinted));
  const m = /(?:try again|retry) in ([\d.]+)\s*(ms|s|sec|seconds?)/i.exec(String(e?.message || ''));
  if (m) return Math.min(65000, Math.max(1000, +m[1] * (m[2] === 'ms' ? 1 : 1000)));
  return [4000, 10000, 25000][Math.min(attempt, 2)];
}

/** Plain-language version of an error for the chat, keeping the provider's own words at the end. */
export function friendlyError(e, kind, engine) {
  const who = engine?.providerName || 'The AI provider';
  const model = engine?.label || 'This model';
  const detail = String(e?.message || e || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  let text;
  if (kind === 'context') text = `${model} could not fit this conversation in its memory, even after shortening it. Start a new chat (the trash icon), or pick a model with a bigger memory in the model menu.` + (engine?.local ? ' On this computer, a larger model or more free memory lets local AI hold longer chats.' : '');
  else if (kind === 'rate') text = `${who} is limiting how many requests you can send right now (a rate limit or usage quota). Wait a minute and try again, or switch models in the model menu. The free local model has no limits.`;
  else if (kind === 'busy') text = `${who} is busy right now. Try again in a moment.`;
  else return e instanceof Error ? e : new Error(detail);
  const err = new Error(text + (detail ? `\n\n(${detail})` : ''));
  err.kind = kind; err.cause = e;
  return err;
}

export const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});
