// Anthropic Claude adapter, using the official Anthropic TypeScript SDK (vendored).
// Your key stays on this computer and is sent only to Anthropic.
import Anthropic from '@anthropic-ai/sdk';

export function supportsTools() { return true; }

const clients = new Map();
function client(key) {
  if (!clients.has(key)) clients.set(key, new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 }));
  return clients.get(key);
}

/** Convert Enterprise messages to Anthropic content blocks. Replays raw assistant blocks (incl. thinking) unchanged. */
function toAnthropic(messages) {
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks); else out.push({ role, content: [...blocks] });
  };
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') { push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content ?? ''), ...(m.is_error ? { is_error: true } : {}) }]); continue; }
    if (m.role === 'assistant') {
      if (m._raw?.anthropic) { push('assistant', m._raw.anthropic); continue; }
      const blocks = [];
      const text = typeof m.content === 'string' ? m.content : (m.content || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n');
      if (text) blocks.push({ type: 'text', text });
      for (const c of m.tool_calls || []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args || {} });
      if (blocks.length) push('assistant', blocks);
      continue;
    }
    const blocks = Array.isArray(m.content)
      ? m.content.map((p) => p.type === 'image' ? { type: 'image', source: { type: 'base64', media_type: p.mime || 'image/png', data: p.data } } : { type: 'text', text: p.text || '' })
      : [{ type: 'text', text: String(m.content ?? '') }];
    push('user', blocks);
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: [{ type: 'text', text: '(continue)' }] });
  return out;
}

function validateInput(tool, input) {
  // Eager input streaming means the server no longer validates; check required fields ourselves.
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Tool input must be a JSON object.';
  for (const r of tool.parameters?.required || []) if (!(r in input)) return `Missing required argument "${r}".`;
  return null;
}

export async function turn({ engine, conf, system, messages, tools, signal, json, onText, onThinking, effort, purpose, maxTokens }) {
  if (!conf.key) throw new Error('Add your Anthropic API key in Settings → AI models & keys.');
  const c = client(conf.key);
  const params = {
    model: engine.model,
    max_tokens: maxTokens || 64000,
    messages: toAnthropic(messages),
    cache_control: { type: 'ephemeral' },
  };
  if (system) params.system = system;
  // Thinking is adaptive on current models; show a readable summary while it works.
  params.thinking = { type: 'adaptive', display: 'summarized' };
  params.output_config = { effort: effort || (purpose === 'code' ? 'high' : purpose === 'fast' ? 'low' : 'medium') };
  if (tools?.length) params.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters || { type: 'object', properties: {} }, eager_input_streaming: true }));

  const run = async (useFallbacks) => {
    const stream = useFallbacks
      ? c.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
      : c.messages.stream(params, { signal });
    stream.on('text', (d) => onText(d));
    stream.on('thinking', (d) => onThinking?.(d));
    return stream.finalMessage();
  };

  let msg;
  try { msg = await run(true); }
  catch (e) {
    if (e instanceof Anthropic.BadRequestError && /fallback|beta/i.test(e.message || '')) msg = await run(false);
    else throw friendly(e);
  }

  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const toolCalls = [];
  for (const b of msg.content) {
    if (b.type !== 'tool_use') continue;
    const tool = tools.find((t) => t.name === b.name);
    const problem = tool ? validateInput(tool, b.input) : null;
    toolCalls.push({ id: b.id, name: b.name, args: problem ? { _invalid: problem } : b.input });
  }
  const stop = msg.stop_reason === 'tool_use' ? 'tool_use' : msg.stop_reason === 'max_tokens' ? 'max_tokens' : msg.stop_reason === 'refusal' ? 'refusal' : 'end_turn';
  return { text, toolCalls: stop === 'refusal' ? [] : toolCalls, stop, raw: { anthropic: msg.content } };
}

function friendly(e) {
  // The SDK has already retried rate limits and overloads (maxRetries), so mark them as not worth another automatic retry.
  const tag = (err) => Object.assign(err, { status: e.status, noRetry: true });
  if (e instanceof Anthropic.AuthenticationError) return tag(new Error('Anthropic rejected the API key. Check it in Settings → AI models & keys.'));
  if (e instanceof Anthropic.PermissionDeniedError) return tag(new Error('This Anthropic key cannot use that model.'));
  if (e instanceof Anthropic.NotFoundError) return tag(new Error('Anthropic could not find that model.'));
  if (e instanceof Anthropic.RateLimitError) return tag(new Error('Anthropic rate limit reached (429). Wait a moment and try again.'));
  if (e instanceof Anthropic.APIConnectionError) return new Error('Could not reach Anthropic. Check your internet connection.');
  if (e instanceof Anthropic.APIError) { const err = new Error(`Anthropic error ${e.status ?? ''}: ${e.message}`); err.status = e.status; if (e.status >= 500 || e.status === 429) err.noRetry = true; return err; }
  return e;
}

export async function listModels(conf) {
  const c = client(conf.key); const ids = [];
  for await (const m of c.models.list()) ids.push(m.id);
  return ids;
}
