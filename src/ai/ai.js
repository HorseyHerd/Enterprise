// Enterprise AI client: one interface over local models (llama.cpp, Ollama, LM Studio) and
// bring-your-own-key cloud providers. Includes a tool-using agent loop that works with every engine.
import { settings } from '../core/settings.js';
import { bus } from '../core/bus.js';
import { platform } from '../core/platform.js';
import { commands } from '../core/commands.js';
import { PROVIDERS } from './providers.js';

const adapters = {
  openai: () => import('./adapters/openai.js'),
  anthropic: () => import('./adapters/anthropic.js'),
  gemini: () => import('./adapters/gemini.js'),
};

const detected = { local: null, ollama: null, lmstudio: null }; // null = unknown, [] = none, [models] = found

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
      let models = pid === 'local' ? detected.local.map((m) => m.id) : (pid === 'ollama' || pid === 'lmstudio') && detected[pid]?.length ? detected[pid] : (c.models?.length ? c.models : p.models || []);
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
    const order = purpose === 'code' ? ['anthropic', 'openai', 'gemini', 'local', 'ollama', 'lmstudio', 'deepseek', 'mistral', 'openrouter', 'groq', 'xai', 'together', 'custom']
      : ['local', 'ollama', 'lmstudio', 'anthropic', 'openai', 'gemini', 'mistral', 'deepseek', 'groq', 'openrouter', 'xai', 'together', 'custom'];
    for (const pid of order) {
      const c = ai.config(pid); const cands = list.filter((e) => e.provider === pid); if (!cands.length) continue;
      return cands.find((e) => e.model === c.model) || cands.find((e) => e.model === PROVIDERS[pid].defaultModel) || cands[0];
    }
    return list[0];
  },

  hasAny(purpose = 'chat') { return !!ai.resolve(purpose); },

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
    let system = opts.system || '';
    if (tools.length && !nativeTools) system += '\n\n' + textToolProtocol(tools);
    if (opts.json) system += '\n\nRespond with valid JSON only, no prose, no code fences.';
    let full = '', steps = 0;
    const maxSteps = opts.maxSteps ?? 16;
    bus.emit('ai:busy', true);
    try {
      while (true) {
        steps++;
        let turnText = '';
        const res = await mod.turn({
          engine: eng, conf, system, messages, tools: nativeTools ? tools : [], signal: opts.signal, json: opts.json,
          effort: opts.effort, maxTokens: opts.maxTokens, purpose: opts.purpose,
          onText: (d) => { turnText += d; full += d; opts.onText?.(d, full); },
          onThinking: opts.onThinking,
        });
        let calls = res.toolCalls || [];
        let assistantText = res.text ?? turnText;
        if (tools.length && !nativeTools) { const parsed = parseTextTools(assistantText, tools); calls = parsed.calls; }
        messages.push({ role: 'assistant', content: assistantText, tool_calls: nativeTools && calls.length ? calls : undefined, _raw: res.raw });
        if (res.stop === 'refusal') { const note = '\n\n_The model declined this request._'; full += note; opts.onText?.(note, full); break; }
        if (!calls.length || steps >= maxSteps) break;
        if (res.stop === 'max_tokens') throw new Error('The response was cut off before the tool call finished. Try a shorter request.');
        // Execute tool calls (read-only ones run automatically; changes may need approval).
        const results = [];
        for (const call of calls) {
          const tool = tools.find((t) => t.name === call.name);
          opts.onToolCall?.(call);
          let result;
          if (!tool) result = { error: 'Unknown tool ' + call.name };
          else {
            const ok = tool.mutates && opts.approve ? await opts.approve(call, tool) : true;
            if (!ok) result = { skipped: true, note: 'The user chose not to apply this change.' };
            else {
              try { result = await tool.run(call.args || {}, { signal: opts.signal }); }
              catch (e) { result = { error: e.message || String(e) }; }
            }
          }
          opts.onToolResult?.(call, result);
          results.push({ call, result });
        }
        if (nativeTools) for (const { call, result } of results) messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: stringifyResult(result), is_error: !!result?.error });
        else messages.push({ role: 'user', content: 'Tool results:\n' + results.map(({ call, result }) => `<result name="${call.name}">\n${stringifyResult(result)}\n</result>`).join('\n') + '\nContinue. If the task is done, reply with a short summary and no more tool calls.' });
        if (opts.signal?.aborted) break;
        full += '\n\n'; opts.onText?.('\n\n', full);
      }
    } finally { bus.emit('ai:busy', false); }
    const text = nativeTools || !tools.length ? full : stripToolBlocks(full);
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

  async detect() { await detectLocal(); refreshStatus(); },
  status: () => statusInfo(),
};

export function modelLabel(pid, m) {
  if (pid === 'local') { const d = detected.local?.find((x) => x.id === m); return d?.name || m; }
  const nice = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-fable-5-2': 'Claude Fable 5.2' };
  return nice[m] || m;
}

function providerConf(pid) {
  const p = PROVIDERS[pid], c = ai.config(pid);
  if (pid === 'local') return { baseUrl: '/v1', headers: platform.serviceHeaders(), local: true };
  return { key: c.key || '', baseUrl: (c.baseUrl || p.baseUrl || '').replace(/\/$/, ''), headers: {}, local: !!p.local, pid };
}

/* ---------- Text tool protocol (for models without native tool calling) ---------- */
function textToolProtocol(tools) {
  return `You can use tools. To call a tool, write a block exactly like this (one block per call, JSON arguments):
<tool name="TOOL_NAME">{"arg": "value"}</tool>
After your tool blocks, stop and wait: the results will be sent back to you. Only call tools when needed. When the task is finished, answer normally without tool blocks.
Available tools:
${tools.map((t) => `- ${t.name}: ${t.description}\n  arguments (JSON schema): ${JSON.stringify(t.parameters?.properties || {})}`).join('\n')}`;
}
function parseTextTools(text, tools) {
  const calls = []; const re = /<tool\s+name="([\w.-]+)"\s*>([\s\S]*?)<\/tool>/g; let m;
  while ((m = re.exec(text))) {
    if (!tools.some((t) => t.name === m[1])) continue;
    let args = {}; try { args = parseJSONLoose(m[2]); } catch { args = { _raw: m[2] }; }
    calls.push({ id: 'call_' + calls.length + '_' + Date.now().toString(36), name: m[1], args });
  }
  return { calls };
}
const stripToolBlocks = (t) => t.replace(/<tool\s+name="[\w.-]+"\s*>[\s\S]*?<\/tool>/g, '').replace(/\n{3,}/g, '\n\n');
function stringifyResult(r) { if (typeof r === 'string') return r.slice(0, 60000); try { return JSON.stringify(r, null, 1).slice(0, 60000); } catch { return String(r); } }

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
async function detectLocal() {
  const tasks = [];
  if (platform.service) tasks.push(platform.api('/api/llm/status').then((s) => { detected.local = (s.models || []).filter((m) => m.downloaded).map((m) => ({ id: m.id, name: m.name })); detected.localInfo = s; }).catch(() => { detected.local = []; }));
  else detected.local = [];
  const ollamaUrl = (ai.config('ollama').baseUrl || 'http://127.0.0.1:11434/v1').replace(/\/v1\/?$/, '') + '/api/tags';
  const lmUrl = (ai.config('lmstudio').baseUrl || 'http://127.0.0.1:1234/v1') + '/models';
  if (platform.service) {
    tasks.push(platform.api('/api/probe', { targets: [{ id: 'ollama', url: ollamaUrl }, { id: 'lmstudio', url: lmUrl }] }).then((r) => {
      detected.ollama = r.ollama ? (r.ollama.models || []).map((m) => m.name) : [];
      detected.lmstudio = r.lmstudio ? (r.lmstudio.data || []).map((m) => m.id) : [];
    }).catch(() => { detected.ollama = []; detected.lmstudio = []; }));
  } else {
    const probe = async (pid, url, pick) => {
      try { const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 1500); const r = await fetch(url, { signal: ctrl.signal }); clearTimeout(t); if (!r.ok) throw 0; detected[pid] = pick(await r.json()); }
      catch { detected[pid] = []; }
    };
    tasks.push(probe('ollama', ollamaUrl, (j) => (j.models || []).map((m) => m.name)));
    tasks.push(probe('lmstudio', lmUrl, (j) => (j.data || []).map((m) => m.id)));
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
