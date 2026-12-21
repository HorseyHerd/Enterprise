// OpenAI-compatible chat adapter: OpenAI, Enterprise Local AI, Ollama, LM Studio, Groq, Mistral,
// OpenRouter, DeepSeek, xAI, Together and any custom server.
import { platform } from '../../core/platform.js';
import { readSSE, errorFrom } from './sse.js';

export function supportsTools(engine) {
  // Enterprise Local AI calls tools in each model's own trained format, with the arguments held to the tool's
  // settings by a grammar. Ollama, LM Studio and custom servers use Enterprise's text tool protocol (works with any model).
  return !['ollama', 'lmstudio', 'custom'].includes(engine.provider);
}

function toOpenAIMessages(system, messages) {
  const out = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'tool') { out.push({ role: 'tool', tool_call_id: m.tool_call_id, content: m.content }); continue; }
    if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: typeof m.content === 'string' ? m.content : textOf(m.content) || null };
      if (m.tool_calls?.length) msg.tool_calls = m.tool_calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } }));
      out.push(msg); continue;
    }
    if (Array.isArray(m.content)) {
      out.push({ role: m.role, content: m.content.map((p) => p.type === 'image' ? { type: 'image_url', image_url: { url: `data:${p.mime || 'image/png'};base64,${p.data}` } } : { type: 'text', text: p.text }) });
    } else out.push({ role: m.role === 'system' ? 'system' : m.role, content: m.content });
  }
  return out;
}
const textOf = (parts) => Array.isArray(parts) ? parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : String(parts || '');

export async function turn({ engine, conf, system, messages, tools, signal, json, onText, onThinking, maxTokens, steady }) {
  const body = { model: engine.model, messages: toOpenAIMessages(system, messages), stream: true };
  if (tools?.length) body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters || { type: 'object', properties: {} } } }));
  if (json && engine.provider !== 'anthropic') body.response_format = { type: 'json_object' };
  if (engine.provider === 'openai') body.stream_options = { include_usage: true };
  if (maxTokens && engine.provider !== 'openai') body.max_tokens = maxTokens;
  // Models on this computer follow the tool format and JSON more reliably with less randomness.
  if (conf.local && steady) body.temperature = 0.3;
  const headers = { 'content-type': 'application/json', ...(conf.headers || {}) };
  if (conf.key) headers.authorization = 'Bearer ' + conf.key;
  if (engine.provider === 'openrouter') { headers['X-Title'] = 'Enterprise'; }
  const url = (conf.baseUrl || '') + '/chat/completions';
  const doFetch = conf.local && !url.startsWith('/') ? platform.fetch : (u, i) => fetch(u, i);
  let res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!res.ok && body.response_format && res.status === 400) { delete body.response_format; res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal }); }
  if (!res.ok) throw await errorFrom(res, engine.providerName || engine.provider);

  let text = '', stop = 'end_turn'; const calls = [];
  let inThink = false; // some local models stream <think>…</think>
  for await (const ev of readSSE(res, signal)) {
    if (ev.data === '[DONE]') break;
    let j; try { j = JSON.parse(ev.data); } catch { continue; }
    if (j.error) throw new Error(j.error.message || 'Model error');
    const ch = j.choices?.[0]; if (!ch) continue;
    const d = ch.delta || {};
    if (d.reasoning_content || d.reasoning) onThinking?.(d.reasoning_content || d.reasoning);
    if (d.content) {
      let piece = d.content;
      // Route <think> sections to the thinking channel.
      if (piece.includes('<think>')) { inThink = true; piece = piece.replace('<think>', ''); }
      if (inThink) {
        const end = piece.indexOf('</think>');
        if (end >= 0) { onThinking?.(piece.slice(0, end)); inThink = false; piece = piece.slice(end + 8); } else { onThinking?.(piece); piece = ''; }
      }
      if (piece) { text += piece; onText(piece); }
    }
    for (const tc of d.tool_calls || []) {
      const i = tc.index ?? calls.length;
      calls[i] = calls[i] || { id: tc.id || 'call_' + i, name: '', argText: '' };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].name += tc.function.name;
      if (tc.function?.arguments) calls[i].argText += tc.function.arguments;
    }
    if (ch.finish_reason) stop = ch.finish_reason === 'length' ? 'max_tokens' : ch.finish_reason === 'tool_calls' ? 'tool_use' : ch.finish_reason === 'content_filter' ? 'refusal' : 'end_turn';
  }
  const toolCalls = calls.filter(Boolean).map((c) => { let args = {}; try { args = c.argText ? JSON.parse(c.argText) : {}; } catch { args = { _invalid_json: c.argText }; } return { id: c.id, name: c.name, args }; });
  return { text, toolCalls, stop };
}

/** List models from an OpenAI-compatible server. */
export async function listModels(conf) {
  const headers = { ...(conf.headers || {}) }; if (conf.key) headers.authorization = 'Bearer ' + conf.key;
  const res = await platform.fetch(conf.baseUrl + '/models', { headers });
  if (!res.ok) throw await errorFrom(res, 'Model list');
  const j = await res.json();
  return (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean).sort();
}
