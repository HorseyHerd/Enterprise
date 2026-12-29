// Enterprise AI client: one interface over local models (llama.cpp, Ollama, LM Studio) and
// bring-your-own-key cloud providers. Includes a tool-using agent loop that works with every engine.
import { settings } from '../core/settings.js';
import { bus } from '../core/bus.js';
import { platform } from '../core/platform.js';
import { commands } from '../core/commands.js';
import { PROVIDERS } from './providers.js';
import { inputBudget, fitConversation, toolResultCap, classifyError, retryDelay, friendlyError, sleep } from './context.js';

const adapters = {
  openai: () => import('./adapters/openai.js'),
  anthropic: () => import('./adapters/anthropic.js'),
  gemini: () => import('./adapters/gemini.js'),
};

const detected = { local: null, localImage: null, ollama: null, lmstudio: null }; // null = unknown, [] = none, [models] = found
// When a model says a request was too long, remember the size that worked so the next message fits the first time.
// The key includes the context setting, so changing it in Settings starts fresh.
const learnedBudget = new Map();

export const ai = {
  PROVIDERS,
  detected,

  /** Provider config saved in settings: {key, baseUrl, model, models:[]} */
  config(pid) { return (settings.get('ai.providers') || {})[pid] || {}; },
  setConfig(pid, patch) { settings.patch('ai.providers', { [pid]: { ...ai.config(pid), ...patch } }); refreshStatus(); },

  /** Is this provider usable right now? */
  ready(pid) {
    const p = PROVIDERS[pid], c = ai.config(pid); if (!p) return false;
    if (pid === 'local') return !!(detected.local && detected.local.length);
    if (pid === 'localimage') return !!(detected.localImage && detected.localImage.length);
    if (pid === 'ollama' || pid === 'lmstudio') return !!(detected[pid] && detected[pid].length) || !!c.enabled;
    if (pid === 'custom' || pid === 'a1111') return !!(c.baseUrl || p.baseUrl) && !!c.enabled;
    return !!c.key;
  },

  /** All usable engines for a purpose: [{id:'provider:model', provider, model, label, local}] */
  engines(purpose = 'chat') {
    const need = { chat: 'chat', code: 'code', vision: 'vision', image: 'image', stt: 'stt', fast: 'chat' }[purpose] || 'chat';
    const out = [];
    for (const [pid, p] of Object.entries(PROVIDERS)) {
      if (!p.caps.includes(need) || !ai.ready(pid)) continue;
      const c = ai.config(pid);
      let models = pid === 'local' ? detected.local.map((m) => m.id) : pid === 'localimage' ? detected.localImage.map((m) => m.id) : (pid === 'ollama' || pid === 'lmstudio') && detected[pid]?.length ? detected[pid] : (c.models?.length ? c.models : p.models || []);
      if (c.model && !models.includes(c.model)) models = [c.model, ...models];
      if (!models.length && need === 'image') models = [{ openai: 'gpt-image-1', gemini: 'gemini-2.5-flash-image', stability: 'core', a1111: 'default' }[pid] || 'default'];
      if (need === 'image' && pid === 'openai') models = ['gpt-image-1'];
      if (need === 'image' && pid === 'gemini') models = ['gemini-2.5-flash-image'];
      if (need === 'stt') models = [{ openai: 'whisper-1', groq: 'whisper-large-v3-turbo' }[pid]].filter(Boolean);
      for (const m of models) out.push({ id: pid + ':' + m, provider: pid, model: m, label: `${modelLabel(pid, m)}`, providerName: p.name, local: !!p.local });
    }
    if (purpose === 'stt' || purpose === 'vision') out.push(...[]);
    return out;
  },

  /** Resolve which engine to use for a purpose (settings default or best available). */
  resolve(purpose = 'chat', explicit) {
    const want = explicit && explicit !== 'auto' ? explicit : settings.get('ai.default.' + (purpose === 'fast' ? 'chat' : purpose));
    const list = ai.engines(purpose);
    if (want && want !== 'auto') { const hit = list.find((e) => e.id === want); if (hit) return hit; }
    if (!list.length) return null;
    // Coding prefers your strongest cloud model if you added one; otherwise local first (private, unlimited).
    // Pictures: the image AI on this computer first (private, unlimited), then your keys.
    const order = purpose === 'code' ? ['anthropic', 'openai', 'gemini', 'local', 'ollama', 'lmstudio', 'deepseek', 'mistral', 'openrouter', 'groq', 'xai', 'together', 'custom']
      : purpose === 'image' ? ['localimage', 'a1111', 'openai', 'gemini', 'stability']
      : ['local', 'ollama', 'lmstudio', 'anthropic', 'openai', 'gemini', 'mistral', 'deepseek', 'groq', 'openrouter', 'xai', 'together', 'custom'];
    for (const pid of order) {
      const c = ai.config(pid); const cands = list.filter((e) => e.provider === pid); if (!cands.length) continue;
      if (pid === 'localimage') return cands.find((e) => e.model === detected.localImageDefault) || cands[0];
      return cands.find((e) => e.model === c.model) || cands.find((e) => e.model === PROVIDERS[pid].defaultModel) || cands[0];
    }
    return list[0];
  },

  hasAny(purpose = 'chat') { return !!ai.resolve(purpose); },
  /** Pictures can be made: an image AI is ready, or Enterprise Image AI (desktop app) can set itself up on first use. */
  canMakeImages() { return ai.hasAny('image') || !!detected.localImageInfo?.available; },

  /**
   * Chat with optional tools (agent loop).
   * opts: {engine, purpose, system, messages, tools:[{name, description, parameters, run(args), mutates}], onText(delta, full),
   *        onThinking(text), onToolCall(call), onToolResult(call, result), approve(call) -> bool, signal, maxSteps, json, effort}
   * Returns {text, messages, engine}
   */
  async chat(opts) {
    const eng = typeof opts.engine === 'object' && opts.engine ? opts.engine : ai.resolve(opts.purpose || 'chat', opts.engine);
    if (!eng) throw Object.assign(new Error('No AI model is set up yet. Open Settings → AI models & keys to download a free local model or add a key.'), { code: 'no_engine' });
    const p = PROVIDERS[eng.provider];
    const mod = await adapters[p.style]();
    const conf = providerConf(eng.provider);
    const tools = opts.tools || [];
    const nativeTools = tools.length && mod.supportsTools(eng, conf);
    let messages = [...opts.messages];
    // Everything sent must fit in the model's memory (context window): see context.js.
    const fullBudget = inputBudget(eng, ai.config(eng.provider), detected.localInfo);
    const learnKey = eng.id + ':' + (ai.config(eng.provider).context || '') + ':' + (detected.localInfo?.context || '');
    let budget = Math.min(fullBudget, learnedBudget.get(learnKey) ?? Infinity);
    const resultCap = toolResultCap(budget);
    let runStart = messages.length - 1; while (runStart > 0 && messages[runStart].role !== 'user') runStart--;
    let system = opts.system || '';
    if (tools.length && !nativeTools) system += '\n\n' + textToolProtocol(tools, budget < 12000);
    if (opts.json) system += '\n\nRespond with valid JSON only, no prose, no code fences.';
    let full = '', steps = 0, shrinks = 0, waits = 0;
    const maxSteps = opts.maxSteps ?? 16;
    bus.emit('ai:busy', true);
    try {
      while (true) {
        steps++;
        let turnText = '', res;
        // One model turn, retried when the provider says the request is too long (sent shorter) or rate-limited (after a pause).
        while (true) {
          const fit = fitConversation({ system, messages, budget, runStart });
          let streamed = false;
          try {
            res = await mod.turn({
              engine: eng, conf, system: fit.system, messages: fit.messages, tools: nativeTools ? tools : [], signal: opts.signal, json: opts.json,
              effort: opts.effort, maxTokens: opts.maxTokens, purpose: opts.purpose, steady: tools.length > 0 || !!opts.json,
              onText: (d) => { if (!streamed) { streamed = true; opts.onStatus?.(''); } turnText += d; full += d; opts.onText?.(d, full); },
              onThinking: opts.onThinking,
            });
            // Remember a size that worked after shortening; otherwise creep back up in case the server got more memory.
            if (shrinks) learnedBudget.set(learnKey, budget);
            else if (learnedBudget.has(learnKey)) learnedBudget.set(learnKey, Math.min(fullBudget, Math.round(learnedBudget.get(learnKey) * 1.05)));
            break;
          } catch (e) {
            if (opts.signal?.aborted || e?.name === 'AbortError') throw e;
            const kind = classifyError(e);
            if (!streamed && kind === 'context' && shrinks < 3) {
              shrinks++; budget = Math.max(800, Math.floor(Math.min(budget, fit.tokens) * 0.55));
              opts.onStatus?.('The conversation was too long for this model. Shortening it and trying again…');
              continue;
            }
            if (!streamed && (kind === 'rate' || kind === 'busy') && waits < 3 && !e?.noRetry) {
              const ms = retryDelay(e, waits++);
              opts.onStatus?.(`${eng.providerName} ${kind === 'rate' ? 'asked us to slow down' : 'is busy'}. Trying again in ${Math.round(ms / 1000)} s…`);
              await sleep(ms, opts.signal); opts.onStatus?.('');
              continue;
            }
            throw friendlyError(e, kind, eng);
          }
        }
        let calls = res.toolCalls || [];
        let assistantText = res.text ?? turnText;
        if (tools.length && !nativeTools) {
          const parsed = parseTextTools(assistantText, tools); calls = parsed.calls;
          // What the user reads leaves the calls out (the model keeps its own words in the history below).
          if (parsed.found.length && full.endsWith(turnText)) { full = full.slice(0, full.length - turnText.length) + stripToolText(turnText, tools).trim(); opts.onText?.('', full); }
        }
        messages.push({ role: 'assistant', content: assistantText, tool_calls: nativeTools && calls.length ? calls : undefined, _raw: res.raw });
        if (res.stop === 'refusal') { const note = '\n\n_The model declined this request._'; full += note; opts.onText?.(note, full); break; }
        if (!calls.length || steps >= maxSteps) break;
        if (res.stop === 'max_tokens') throw new Error('The response was cut off before the tool call finished. Try a shorter request.');
        // Execute tool calls (read-only ones run automatically; changes may need approval).
        // Arguments are checked first: a call that cannot work is sent back with the reason, without asking you.
        const results = [];
        for (const call of calls) {
          const tool = tools.find((t) => t.name === call.name);
          const chk = tool ? checkToolArgs(tool, call.args) : null;
          if (chk?.args) call.args = chk.args;
          opts.onToolCall?.(call);
          let result;
          if (!tool) result = { error: 'Unknown tool ' + call.name, fix: 'Available tools: ' + tools.map((t) => t.name).join(', ') + '.' };
          else if (chk.error) result = { error: chk.error, fix: chk.fix };
          else {
            const ok = tool.mutates && opts.approve ? await opts.approve(call, tool) : true;
            if (!ok) result = { skipped: true, note: 'The user chose not to apply this change.' };
            else {
              try { result = await tool.run(call.args, { signal: opts.signal }); }
              catch (e) { result = { error: e.message || String(e) }; }
              if (chk.notes.length) result = withNotes(result, chk.notes);
            }
          }
          opts.onToolResult?.(call, result);
          results.push({ call, result });
        }
        const cap = Math.floor(resultCap / (nativeTools ? 1 : Math.max(1, results.length)));
        if (nativeTools) for (const { call, result } of results) messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: stringifyResult(result, cap), is_error: !!result?.error });
        else messages.push({ role: 'user', _toolResults: true, content: 'Tool results:\n' + results.map(({ call, result }) => `<result name="${call.name}">\n${stringifyResult(result, cap)}\n</result>`).join('\n') + '\nContinue. If a tool reported an error, correct the call and try again, or tell the user it did not work. If the task is done, reply with a short summary of what really changed and no more tool calls.' });
        if (opts.signal?.aborted) break;
        full += '\n\n'; opts.onText?.('\n\n', full);
      }
    } finally { bus.emit('ai:busy', false); }
    const text = nativeTools || !tools.length ? full : stripToolText(full, tools);
    return { text: text.trim(), messages, engine: eng };
  },

  /** One-shot completion → text */
  async complete(prompt, opts = {}) { const r = await ai.chat({ ...opts, messages: [{ role: 'user', content: prompt }] }); return r.text; },

  /** Ask for JSON and parse it robustly. */
  async json(prompt, opts = {}) {
    const r = await ai.chat({ ...opts, json: true, messages: [{ role: 'user', content: prompt }] });
    return parseJSONLoose(r.text);
  },

  /** Describe/analyze an image (Blob) with a vision model. */
  async vision(imageBlob, prompt, opts = {}) {
    const { blobToBase64 } = await import('../core/dom.js');
    const data = await blobToBase64(imageBlob);
    const r = await ai.chat({ ...opts, purpose: 'vision', messages: [{ role: 'user', content: [{ type: 'image', mime: imageBlob.type || 'image/png', data }, { type: 'text', text: prompt }] }] });
    return r.text;
  },

  async image(opts) { const { generateImage } = await import('./media.js'); return generateImage(opts); },
  async transcribe(opts) { const { transcribe } = await import('./media.js'); return transcribe(opts); },
  async speak(text, opts) { const { speak } = await import('./media.js'); return speak(text, opts); },

  /** Look for local AI servers now (Settings asks when it opens, so it may reach them even before they are switched on). */
  async detect() { await detectLocal({ asked: true }); refreshStatus(); },
  status: () => statusInfo(),
};

export function modelLabel(pid, m) {
  if (pid === 'local') { const d = detected.local?.find((x) => x.id === m); return d?.name || m; }
  if (pid === 'localimage') { const d = detected.localImage?.find((x) => x.id === m); return d?.name || m; }
  const nice = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-fable-5-2': 'Claude Fable 5.2' };
  return nice[m] || m;
}

function providerConf(pid) {
  const p = PROVIDERS[pid], c = ai.config(pid);
  if (pid === 'local') return { baseUrl: '/v1', headers: platform.serviceHeaders(), local: true };
  return { key: c.key || '', baseUrl: (c.baseUrl || p.baseUrl || '').replace(/\/$/, ''), headers: {}, local: !!p.local, pid };
}

/* ---------- Text tool protocol (for models without native tool calling) ---------- */
function textToolProtocol(tools, compact) {
  // Small local models have little memory, so they get a short signature per tool instead of the full JSON schema.
  const sig = (t) => {
    const props = t.parameters?.properties || {}; const req = t.parameters?.required || [];
    return Object.entries(props).map(([k, v]) => {
      const type = v.enum ? v.enum.map((x) => JSON.stringify(x)).join('|') : v.type || 'any';
      const range = v.minimum != null && v.maximum != null ? ` ${v.minimum}..${v.maximum}` : v.minimum != null ? ` ≥${v.minimum}` : v.maximum != null ? ` ≤${v.maximum}` : '';
      const desc = v.description ? ` (${v.description.length > 70 ? v.description.slice(0, 67) + '…' : v.description})` : '';
      return `${k}${req.includes(k) ? '' : '?'}: ${type}${range}${desc}`;
    }).join(', ');
  };
  const full = (t) => { const req = t.parameters?.required || []; return `- ${t.name}: ${t.description}\n  arguments (JSON schema): ${JSON.stringify(t.parameters?.properties || {})}${req.length ? `\n  required: ${req.join(', ')}` : ''}`; };
  return `You can use tools. To call a tool, write a block exactly like this (one block per call, JSON arguments):
<tool name="TOOL_NAME">{"arg": "value"}</tool>
Use only the argument names listed for that tool, always include the required ones (no "?" after the name), and write numbers as plain numbers.
After your tool blocks, stop and wait: the results will be sent back to you. Only call tools when needed. When the task is finished, answer normally without tool blocks.
Available tools:
${tools.map((t) => compact ? `- ${t.name}(${sig(t)}): ${t.description}` : full(t)).join('\n')}`;
}

/* ---------- Checking tool arguments ---------- */
// Models, small local ones above all, send numbers as text, values out of range, names in another case, or leave out
// something required. Fix what is safe to fix (the result tells the model what was fixed) and refuse the rest with a
// reason it can act on. Returns {args, notes} or {error, fix}.
const normName = (s) => String(s).toLowerCase().replace(/[\s_-]/g, '');
export function checkToolArgs(tool, raw) {
  const props = tool.parameters?.properties || {}; const required = tool.parameters?.required || [];
  const names = Object.keys(props);
  let args = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  if (raw != null && typeof raw !== 'object' && names.length === 1) args = { [names[0]]: raw }; // e.g. "bw" for a one-argument tool
  if ('_invalid_json' in args) { args._raw = args._invalid_json; delete args._invalid_json; }
  if ('_raw' in args) { // the arguments were not JSON
    const text = String(args._raw ?? '').trim(); delete args._raw;
    if (text && names.length === 1) args[names[0]] = text.replace(/^["']|["']$/g, ''); // a tool with one argument, given as plain text
    else if (text && names.length) return { error: 'The arguments were not valid JSON', fix: `Send ${tool.name}'s arguments as one JSON object, like {"${names[0]}": …}.` };
  }
  if (!names.length) return { args, notes: [] }; // the tool declares no arguments: nothing to check
  const out = {}, notes = [], unknown = [];
  for (const [k0, v] of Object.entries(args)) {
    const k = k0 in props ? k0 : names.find((n) => normName(n) === normName(k0));
    if (!k) { unknown.push(k0); continue; }
    if (v == null) continue;
    // Models fill settings they don't mean to use with "" or 0: for an optional setting where that value is not
    // allowed anyway (0 outside its range), it means "not given", not "use the nearest allowed value".
    if (!required.includes(k) && (v === '' || (v === 0 && ((props[k].minimum ?? -Infinity) > 0 || (props[k].maximum ?? Infinity) < 0)))) continue;
    const r = coerceArg(v, props[k]);
    if (r.error) return { error: `"${k}" ${r.error}`, fix: `Call ${tool.name} again with a valid "${k}"` + (r.example !== undefined ? `, for example {"${k}": ${JSON.stringify(r.example)}}.` : '.') };
    if (r.note) notes.push(`${k}: ${r.note}`);
    out[k] = r.value;
  }
  const missing = required.filter((k) => out[k] == null || out[k] === '');
  if (missing.length) return { error: 'Missing ' + missing.map((k) => `"${k}"` + (props[k]?.description ? ` (${props[k].description})` : '')).join(', '), fix: `Call ${tool.name} again and include ${missing.length > 1 ? 'them' : 'it'}.` };
  if (unknown.length) {
    const list = `${tool.name} takes: ${names.join(', ')}.`;
    if (!Object.keys(out).length) return { error: `${tool.name} has no setting called ${unknown.map((k) => `"${k}"`).join(', ')}`, fix: list };
    notes.push(`left out ${unknown.map((k) => `"${k}"`).join(', ')}: not a setting of ${tool.name} (${list})`);
  }
  return { args: out, notes };
}
function coerceArg(v, p = {}) {
  const type = Array.isArray(p.type) ? p.type.find((t) => t !== 'null') : p.type;
  if (type === 'number' || type === 'integer') {
    let n = v;
    if (typeof n === 'string') { const m = n.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(%|px|°|deg|degrees|stops?|dB|bpm|s|ms)?$/i); n = m ? parseFloat(m[1]) : NaN; }
    if (typeof n !== 'number' || !Number.isFinite(n)) return { error: 'must be a number' + (p.minimum != null && p.maximum != null ? ` from ${p.minimum} to ${p.maximum}` : ''), example: exampleNumber(p) };
    n = type === 'integer' ? Math.round(n) : +n.toPrecision(10); // 0.5000000000000001 → 0.5
    let note;
    if (p.minimum != null && n < p.minimum) { note = `${n} is below the lowest allowed value, so ${p.minimum} was used`; n = p.minimum; }
    if (p.maximum != null && n > p.maximum) { note = `${n} is above the highest allowed value, so ${p.maximum} was used`; n = p.maximum; }
    if (p.enum && !p.enum.includes(n)) return { error: 'must be one of: ' + p.enum.join(', ') };
    return { value: n, note };
  }
  if (type === 'boolean') {
    if (typeof v === 'boolean') return { value: v };
    const s = String(v).trim().toLowerCase();
    if (['true', 'yes', 'on', '1'].includes(s)) return { value: true };
    if (['false', 'no', 'off', '0'].includes(s)) return { value: false };
    return { error: 'must be true or false' };
  }
  if (type === 'string') {
    let s = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (p.enum) { const hit = p.enum.find((e) => e === s) ?? p.enum.find((e) => normName(e) === normName(s)); if (hit == null) return { error: 'must be one of: ' + p.enum.join(', ') }; s = hit; }
    return { value: s };
  }
  if (type === 'array') {
    if (Array.isArray(v)) return { value: v };
    if (typeof v === 'string') { try { const j = JSON.parse(v); if (Array.isArray(j)) return { value: j }; } catch { } }
    return { value: [v] }; // a single item given on its own
  }
  if (type === 'object') {
    if (v && typeof v === 'object' && !Array.isArray(v)) return { value: v };
    if (typeof v === 'string') { try { const j = JSON.parse(v); if (j && typeof j === 'object' && !Array.isArray(j)) return { value: j }; } catch { } }
    return { error: 'must be a JSON object' };
  }
  return { value: v };
}
// A modest value to show in an error: a small step up when the range spans zero, else its middle.
function exampleNumber(p) {
  const lo = p.minimum, hi = p.maximum; if (lo == null || hi == null) return 1;
  let v = lo < 0 && hi > 0 ? hi * 0.15 : (lo + hi) / 2;
  const mag = 10 ** Math.floor(Math.log10(Math.abs(v) || 1)); v = Math.round(v / mag) * mag;
  return p.type === 'integer' ? Math.round(v) : +v.toPrecision(2);
}
function withNotes(result, notes) {
  const text = 'Adjusted before running: ' + notes.join('; ') + '.';
  if (result && typeof result === 'object' && !Array.isArray(result)) return { ...result, adjusted: text };
  return result == null ? { ok: true, adjusted: text } : { result, adjusted: text };
}
// Tool calls written as text. The protocol asks for <tool name="X">{…}</tool>, but small local models often use the
// format they were trained on instead: <tool_call>{"name": "X", "arguments": {…}}</tool_call> (Qwen, Hermes and
// others), a bare `X {…}` or X({…}), a JSON object with "name" and "arguments", or forget the closing tag.
// Those are accepted only for tools that exist and only when no proper block was written. Returns calls with spans.
export function findToolCalls(text, tools) {
  const known = new Set(tools.map((t) => t.name)); const out = [];
  const add = (name, args, start, end) => { if (known.has(name)) out.push({ name, args, start, end }); };
  const loose = (body) => { try { return parseJSONLoose(body); } catch { return { _raw: body }; } };
  let m; const strict = /<tool\s+name="([\w.-]+)"\s*>([\s\S]*?)<\/tool>/g;
  while ((m = strict.exec(text))) add(m[1], loose(m[2]), m.index, m.index + m[0].length);
  if (out.length) return out;
  const taken = (a, b) => out.some((c) => a < c.end && b > c.start);
  const fromObject = (o, start, end) => { const name = o?.name ?? o?.function?.name ?? o?.tool; let args = o?.arguments ?? o?.parameters ?? o?.args ?? o?.function?.arguments ?? {}; if (typeof args === 'string') args = loose(args); if (typeof name === 'string' && known.has(name) && !taken(start, end)) add(name, args, start, end); };
  // <tool_call>{…}</tool_call>, closing tag optional at the very end
  const hermes = /<tool_call>\s*/g;
  while ((m = hermes.exec(text))) {
    const i = m.index + m[0].length; const j = jsonEnd(text, i); if (j < 0) continue;
    const close = text.slice(j).match(/^\s*<\/tool_call>/); let o = null; try { o = JSON.parse(text.slice(i, j)); } catch { }
    if (o) fromObject(o, m.index, j + (close ? close[0].length : 0));
  }
  // <tool name="X">{…} without </tool>
  const open = /<tool\s+name="([\w.-]+)"\s*>\s*/g;
  while ((m = open.exec(text))) { const i = m.index + m[0].length; const j = jsonEnd(text, i); if (j > 0 && !taken(m.index, j)) { try { add(m[1], JSON.parse(text.slice(i, j)), m.index, j); } catch { } } }
  // X {…}, X({…}), `X` {…}, X: {…}
  for (const name of known) {
    const re = new RegExp('`?\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b`?\\s*(?::\\s*)?(\\(\\s*)?(?=\\{)', 'g');
    while ((m = re.exec(text))) {
      const i = m.index + m[0].length; const j = jsonEnd(text, i); if (j < 0) continue;
      let end = j; const tail = text.slice(j).match(m[1] ? /^\s*\)\s*;?/ : /^\s*;?/); if (tail) end += tail[0].length;
      let args; try { args = JSON.parse(text.slice(i, j)); } catch { continue; }
      if (!taken(m.index, end)) add(name, args, m.index, end);
    }
  }
  // {"name": "X", "arguments": {…}} on its own
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    if (taken(i, i + 1)) continue; const j = jsonEnd(text, i); if (j < 0) continue;
    let o = null; try { o = JSON.parse(text.slice(i, j)); } catch { }
    if (o && typeof o === 'object' && ('arguments' in o || 'parameters' in o)) { fromObject(o, i, j); i = j - 1; }
  }
  return out.sort((a, b) => a.start - b.start);
}
// End index (exclusive) of the JSON object that starts at text[i] (after spaces), or -1.
function jsonEnd(text, i) {
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== '{') return -1;
  let depth = 0, inStr = false, esc = false;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) return k + 1;
  }
  return -1;
}
function parseTextTools(text, tools) {
  const found = findToolCalls(text, tools);
  return { calls: found.map((c, n) => ({ id: 'call_' + n + '_' + Date.now().toString(36), name: c.name, args: c.args })), found };
}
/** The text without its tool calls (what the user should read). */
export function stripToolText(text, tools) {
  let t = String(text);
  for (const c of findToolCalls(t, tools).reverse()) t = t.slice(0, c.start) + t.slice(c.end);
  return t.replace(/<tool\s+name="[\w.-]+"\s*>[\s\S]*?<\/tool>/g, '').replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '')
    .replace(/```(?:json|xml|tool_call)?\s*```/g, '').replace(/\n{3,}/g, '\n\n');
}
function stringifyResult(r, cap = 60000) {
  let t; if (typeof r === 'string') t = r; else { try { t = JSON.stringify(r, null, 1); } catch { t = String(r); } }
  if (t == null) t = String(r);
  if (t.length <= cap) return t;
  const head = Math.floor(cap * 0.75); // keep the start and the end; say how much was left out so the model can ask for less
  return t.slice(0, head) + `\n…[${t.length - cap} characters left out to save memory]…\n` + t.slice(t.length - (cap - head));
}

export function parseJSONLoose(text) {
  if (typeof text !== 'string') return text;
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { }
  const start = t.search(/[[{]/); if (start < 0) throw new Error('No JSON found in the AI response.');
  const open = t[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === open) depth++; else if (c === close && --depth === 0) return JSON.parse(t.slice(start, i + 1));
  }
  throw new Error('Could not read the AI’s JSON response.');
}

/* ---------- Local engine detection ---------- */
async function detectLocal({ asked = false } = {}) {
  const tasks = [];
  if (platform.service) tasks.push(platform.api('/api/llm/status').then((s) => { detected.local = (s.models || []).filter((m) => m.downloaded).map((m) => ({ id: m.id, name: m.name })); detected.localInfo = s; }).catch(() => { detected.local = []; }));
  else detected.local = [];
  if (platform.service) tasks.push(import('./localimage.js').then((m) => m.localImageStatus({ fresh: true })).then((s) => {
    detected.localImage = s.available ? (s.models || []).filter((m) => m.ready).map((m) => ({ id: m.id, name: m.name, edit: m.edit })) : [];
    detected.localImageDefault = s.default; detected.localImageInfo = s;
  }).catch(() => { detected.localImage = []; }));
  else detected.localImage = [];
  const ollamaUrl = (ai.config('ollama').baseUrl || 'http://127.0.0.1:11434/v1').replace(/\/v1\/?$/, '') + '/api/tags';
  const lmUrl = (ai.config('lmstudio').baseUrl || 'http://127.0.0.1:1234/v1') + '/models';
  if (platform.service) {
    tasks.push(platform.api('/api/probe', { targets: [{ id: 'ollama', url: ollamaUrl }, { id: 'lmstudio', url: lmUrl }] }).then((r) => {
      detected.ollama = r.ollama ? (r.ollama.models || []).map((m) => m.name) : [];
      detected.lmstudio = r.lmstudio ? (r.lmstudio.data || []).map((m) => m.id) : [];
    }).catch(() => { detected.ollama = []; detected.lmstudio = []; }));
  } else {
    const probe = async (pid, url, pick) => {
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 1500); const r = await fetch(url, { signal: ctrl.signal }); clearTimeout(t); if (!r.ok) throw 0; detected[pid] = pick(await r.json());
        if (detected[pid].length && !ai.config(pid).enabled) ai.setConfig(pid, { enabled: true }); // found: keep looking for it from now on
      }
      catch { detected[pid] = []; }
    };
    // Without the desktop app's service the page asks Ollama or LM Studio itself. From a phone, the Android app or the
    // web app online that means asking for local-network access, so look only once they are switched on in Settings
    // (or when Enterprise itself runs on this computer, as when developing).
    const devHere = location.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const want = (pid) => asked || devHere || !!(ai.config(pid).enabled || ai.config(pid).baseUrl);
    if (want('ollama')) tasks.push(probe('ollama', ollamaUrl, (j) => (j.models || []).map((m) => m.name))); else detected.ollama = [];
    if (want('lmstudio')) tasks.push(probe('lmstudio', lmUrl, (j) => (j.data || []).map((m) => m.id))); else detected.lmstudio = [];
  }
  await Promise.all(tasks);
}

function statusInfo() {
  const e = ai.resolve('chat');
  if (!e) return { ready: false, label: 'AI: set up', tip: 'No AI model yet. Click to download a free local model or add a key.' };
  return { ready: true, local: e.local, label: (e.local ? 'Local · ' : '') + e.label, tip: `${e.providerName}: ${e.label}\nClick to change models and keys.` };
}
function refreshStatus() { bus.emit('ai:status', statusInfo()); }

export function initAI() {
  refreshStatus();
  detectLocal().then(refreshStatus);
  setInterval(() => detectLocal().then(refreshStatus), 60000);
  bus.on('settings:ai.providers', refreshStatus);
  bus.on('ai:ask', (q) => import('../core/shell.js').then(({ shell }) => shell.send('ai', { kind: 'ask', text: q })));
  import('./assist.js').then(({ registerAssist }) => registerAssist(commands));
}
