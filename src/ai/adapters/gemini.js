// Google Gemini adapter (REST, streaming).
import { readSSE, errorFrom } from './sse.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export function supportsTools() { return true; }

function cleanSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s)) return s.map(cleanSchema);
  const out = {};
  for (const [k, v] of Object.entries(s)) { if (['additionalProperties', '$schema', 'default', 'examples'].includes(k)) continue; out[k] = cleanSchema(v); }
  return out;
}

function toGemini(messages) {
  const contents = [];
  const push = (role, parts) => { const last = contents[contents.length - 1]; if (last && last.role === role) last.parts.push(...parts); else contents.push({ role, parts: [...parts] }); };
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') { let response; try { response = JSON.parse(m.content); } catch { response = { result: m.content }; } if (typeof response !== 'object' || Array.isArray(response) || response === null) response = { result: response }; push('user', [{ functionResponse: { name: m.name, response } }]); continue; }
    if (m.role === 'assistant') {
      if (m._raw?.gemini) { push('model', m._raw.gemini); continue; }
      const parts = []; const text = typeof m.content === 'string' ? m.content : '';
      if (text) parts.push({ text });
      for (const c of m.tool_calls || []) parts.push({ functionCall: { name: c.name, args: c.args || {} } });
      if (parts.length) push('model', parts); continue;
    }
    const parts = Array.isArray(m.content) ? m.content.map((p) => p.type === 'image' ? { inline_data: { mime_type: p.mime || 'image/png', data: p.data } } : { text: p.text || '' }) : [{ text: String(m.content ?? '') }];
    push('user', parts);
  }
  return contents;
}

export async function turn({ engine, conf, system, messages, tools, signal, json, onText, onThinking }) {
  if (!conf.key) throw new Error('Add your Google Gemini API key in Settings → AI models & keys.');
  const body = { contents: toGemini(messages), generationConfig: {} };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools?.length) body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: cleanSchema(t.parameters || { type: 'object', properties: {} }) })) }];
  if (json && !tools?.length) body.generationConfig.responseMimeType = 'application/json';
  body.generationConfig.thinkingConfig = { includeThoughts: true };
  let res = await fetch(`${BASE}/models/${encodeURIComponent(engine.model)}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': conf.key }, body: JSON.stringify(body), signal });
  if (res.status === 400) { // older models reject thinkingConfig
    delete body.generationConfig.thinkingConfig;
    res = await fetch(`${BASE}/models/${encodeURIComponent(engine.model)}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': conf.key }, body: JSON.stringify(body), signal });
  }
  if (!res.ok) throw await errorFrom(res, 'Gemini');
  let text = '', stop = 'end_turn'; const toolCalls = []; const rawParts = [];
  for await (const ev of readSSE(res, signal)) {
    let j; try { j = JSON.parse(ev.data); } catch { continue; }
    const cand = j.candidates?.[0]; if (!cand) { if (j.promptFeedback?.blockReason) stop = 'refusal'; continue; }
    for (const p of cand.content?.parts || []) {
      rawParts.push(p);
      if (p.thought && p.text) onThinking?.(p.text);
      else if (p.text) { text += p.text; onText(p.text); }
      if (p.functionCall) toolCalls.push({ id: 'call_' + toolCalls.length + '_' + Date.now().toString(36), name: p.functionCall.name, args: p.functionCall.args || {} });
    }
    if (cand.finishReason === 'MAX_TOKENS') stop = 'max_tokens'; else if (cand.finishReason === 'SAFETY') stop = 'refusal';
  }
  if (toolCalls.length) stop = 'tool_use';
  return { text, toolCalls, stop, raw: { gemini: mergeParts(rawParts) } };
}

function mergeParts(parts) {
  // Streaming splits text into many parts; merge adjacent plain text parts but keep function calls and signatures intact.
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (last && p.text != null && last.text != null && !p.functionCall && !last.functionCall && !!p.thought === !!last.thought && !p.thoughtSignature && !last.thoughtSignature) last.text += p.text;
    else out.push({ ...p });
  }
  return out;
}

export async function listModels(conf) {
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': conf.key } });
  if (!res.ok) throw await errorFrom(res, 'Gemini');
  const j = await res.json();
  return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
}
