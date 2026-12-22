// Conversation UI shared by the Enterprise AI app and the AI side panel in every app.
import { h, clear, blobToBase64, copyText, uid, pickFiles, kbd } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, dropdown, toast, spinner } from '../core/ui.js';
import { settings } from '../core/settings.js';
import { bus } from '../core/bus.js';
import { ai, modelLabel } from './ai.js';
import { renderMarkdown } from './markdown.js';
import { helpAnswer, interpret } from './assist.js';
import { commands } from '../core/commands.js';
import { learn } from '../core/learn.js';

/**
 * opts: {purpose, getSystem(), getTools(), placeholder, empty(), codeActions, compact, onChange(messages), initial, attachContext}
 */
export function createConversation(opts) {
  let messages = opts.initial ? [...opts.initial] : [];
  let busy = false, ctrl = null, attachments = [];
  let engineId = settings.get('ai.default.' + (opts.purpose || 'chat'));

  const log = h('div.conv-log', { role: 'log', 'aria-live': 'polite' });
  const input = h('textarea.conv-input', { rows: 1, placeholder: opts.placeholder || 'Ask anything…', spellcheck: true });
  const attachRow = h('div.conv-attach');
  const engineBtn = h('button.conv-engine', { type: 'button', onclick: (e) => pickEngine(e.currentTarget) });
  const sendBtn = button({ icon: 'arrow-up', title: 'Send (Enter)', variant: 'primary', onClick: () => submit() });
  const stopBtn = button({ icon: 'square', title: 'Stop', onClick: () => ctrl?.abort(), cls: 'hidden' });
  const box = h('div.conv-box', attachRow, input, h('div.conv-box-row',
    iconBtn('image-plus', 'Attach image', () => attach(), { size: 'sm' }),
    engineBtn, h('div.spacer'), stopBtn, sendBtn));
  const el = h('div', { class: 'conv' + (opts.compact ? ' compact' : '') }, log, h('div.conv-foot', box));

  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  input.addEventListener('paste', async (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); for (const f of files) await addImage(f); }
  });
  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(220, input.scrollHeight) + 'px'; }

  function updateEngine() {
    const e = ai.resolve(opts.purpose || 'chat', engineId);
    clear(engineBtn).append(icon(e?.local ? 'cpu' : e ? 'sparkles' : 'circle-dashed', 13), h('span', e ? e.label : 'Set up AI'), icon('chevron-down', 12));
    engineBtn.dataset.tip = e ? `${e.providerName}${e.local ? ' (runs on this computer)' : ''}` : 'No AI model yet';
  }
  function pickEngine(anchor) {
    const list = ai.engines(opts.purpose || 'chat');
    const groups = {};
    for (const e of list) (groups[e.providerName] ||= []).push(e);
    const items = [{ label: 'Automatic (best available)', checked: !engineId || engineId === 'auto', onClick: () => { engineId = 'auto'; updateEngine(); } }];
    for (const [g, es] of Object.entries(groups)) { items.push('-', { header: g }); for (const e of es) items.push({ label: e.label, icon: e.local ? 'cpu' : 'cloud', checked: e.id === engineId, onClick: () => { engineId = e.id; updateEngine(); } }); }
    items.push('-', { label: 'Set up models and keys…', icon: 'key-round', onClick: () => import('../core/shell.js').then(({ shell }) => shell.openSettings('ai')) });
    dropdown(anchor, items, { minWidth: 260 });
  }
  bus.on('ai:status', updateEngine); updateEngine();

  async function attach() { for (const f of await pickFiles({ accept: 'image/*', multiple: true })) await addImage(f); }
  async function addImage(blob) {
    const data = await blobToBase64(blob); const a = { id: uid('att'), mime: blob.type || 'image/png', data, url: URL.createObjectURL(blob) };
    attachments.push(a);
    attachRow.append(h('div.conv-thumb', { dataset: { id: a.id } }, h('img', { src: a.url, alt: '' }), h('button', { type: 'button', onclick: (e) => { attachments = attachments.filter((x) => x.id !== a.id); e.currentTarget.parentElement.remove(); } }, icon('x', 12))));
  }

  function render() {
    clear(log);
    if (!messages.length) { log.append(opts.empty?.() || h('div')); return; }
    for (const m of messages) if (!m.hidden) log.append(renderMessage(m));
    scroll();
  }
  const scroll = () => requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });

  function renderMessage(m) {
    if (m.role === 'user') {
      const parts = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }];
      return h('div.msg.user', h('div.msg-bubble', parts.map((p) => p.type === 'image' ? h('img.msg-img', { src: `data:${p.mime};base64,${p.data}`, alt: 'attached image' }) : h('div.msg-text', p.display || p.text))));
    }
    const body = h('div.msg-body');
    if (m.thinking) body.append(h('details.msg-think', h('summary', icon('brain', 13), 'Thought process'), h('div.msg-think-text', m.thinking)));
    for (const t of m.tools || []) body.append(toolCard(t));
    const shown = visibleText(m.display ?? m.content ?? '');
    body.append(renderMarkdown(shown, { codeActions: opts.codeActions }));
    const actions = h('div.msg-actions',
      iconBtn('copy', 'Copy', async () => { await copyText(shown); toast('Copied', { ms: 1200 }); }, { size: 'sm' }),
      m === messages[messages.length - 1] ? iconBtn('refresh-cw', 'Regenerate', () => regenerate(), { size: 'sm' }) : null,
      ...(opts.messageActions || []).map((a) => iconBtn(a.icon, a.label, () => a.run(shown), { size: 'sm' })),
      m.engine ? h('span.msg-engine', m.engine) : null);
    return h('div.msg.assistant', h('div.msg-avatar', icon('sparkles', 14)), h('div.msg-main', body, actions));
  }

  function toolCard(t) {
    const state = t.state || 'running';
    return h('div', { class: 'tool-card ' + state },
      icon(state === 'done' ? 'circle-check' : state === 'skipped' ? 'circle-stop' : state === 'error' ? 'circle-alert' : 'loader-circle', 14, state === 'running' ? 'spin' : ''),
      h('span.tool-name', t.title || t.name), t.summary ? h('span.tool-sum', t.summary) : null);
  }

  async function submit(textOverride) {
    if (busy) return;
    const text = (textOverride ?? input.value).trim();
    if (!text && !attachments.length) return;
    input.value = ''; autosize();
    const content = attachments.length ? [...attachments.map((a) => ({ type: 'image', mime: a.mime, data: a.data })), { type: 'text', text }] : text;
    attachments.forEach((a) => URL.revokeObjectURL(a.url)); attachments = []; clear(attachRow);
    messages.push({ role: 'user', content });
    await respond();
  }

  async function regenerate() {
    if (busy) return;
    while (messages.length && messages[messages.length - 1].role !== 'user') messages.pop();
    await respond();
  }

  async function respond() {
    const eng = ai.resolve(opts.purpose || 'chat', engineId);
    const lastUser = messages[messages.length - 1];
    const lastText = typeof lastUser.content === 'string' ? lastUser.content : lastUser.content.find((p) => p.type === 'text')?.text || '';
    render();
    if (!eng) { offlineReply(lastText); return; }
    busy = true; ctrl = new AbortController(); sendBtn.classList.add('hidden'); stopBtn.classList.remove('hidden');
    const am = { role: 'assistant', content: '', tools: [], engine: eng.label };
    messages.push(am);
    const view = renderMessage(am); log.append(view); scroll();
    const body = view.querySelector('.msg-body');
    const typing = h('div.typing', h('span'), h('span'), h('span')); body.append(typing);
    const statusEl = h('div.msg-status');
    let thinkEl = null, mdEl = null, pending = false;
    const paint = () => {
      pending = false; typing.remove();
      const nm = renderMarkdown(visibleText(am.content), { codeActions: opts.codeActions });
      if (mdEl) mdEl.replaceWith(nm); else body.append(nm);
      mdEl = nm; scroll();
    };
    const history = messages.slice(0, -1).filter((m) => !m.uiOnly).map((m) => ({ role: m.role, content: m.content, tool_calls: m.tool_calls, tool_call_id: m.tool_call_id, name: m.name, _raw: m._raw, _toolResults: m._toolResults }));
    try {
      const tools = opts.getTools?.() || [];
      const applyAll = { on: false }; let changed = false;
      // What the user told Enterprise about how they like AI to help (answers to its quick questions) rides along.
      const learned = learn.context(); const system = (opts.getSystem?.() || DEFAULT_SYSTEM) + (learned ? '\n\n' + learned : '');
      const res = await ai.chat({
        engine: eng, purpose: opts.purpose || 'chat', system, messages: history, tools, signal: ctrl.signal,
        onText: (d, full) => { am.content = full ?? am.content + d; if (!pending) { pending = true; requestAnimationFrame(paint); } },
        onThinking: (t) => {
          am.thinking = (am.thinking || '') + t;
          if (!thinkEl) { thinkEl = h('details.msg-think', h('summary', icon('brain', 13), 'Thinking…'), h('div.msg-think-text')); body.insertBefore(thinkEl, body.firstChild); }
          thinkEl.querySelector('.msg-think-text').textContent = am.thinking;
        },
        onToolCall: (call) => { const tool = tools.find((t) => t.name === call.name); const t = { id: call.id, name: call.name, title: tool?.title || call.name, summary: tool?.summarize?.(call.args) || '', state: 'running' }; am.tools.push(t); const card = toolCard(t); card.dataset.id = call.id; body.insertBefore(card, mdEl || typing); scroll(); },
        onToolResult: (call, result) => {
          const t = am.tools.find((x) => x.id === call.id); if (!t) return;
          t.state = result?.error ? 'error' : result?.skipped ? 'skipped' : 'done'; if (result?.error) t.summary = result.error;
          if (t.state === 'done' && tools.find((x) => x.name === call.name)?.mutates) changed = true;
          const old = body.querySelector(`.tool-card[data-id="${call.id}"]`); if (old) { const nc = toolCard(t); nc.dataset.id = call.id; old.replaceWith(nc); }
        },
        approve: (call, tool) => settings.get('ai.helpStyle') === 'apply' || applyAll.on ? true : askApproval(body, call, tool, applyAll),
        onStatus: (t) => { if (t) { statusEl.textContent = t; if (!statusEl.isConnected) body.append(statusEl); scroll(); } else statusEl.remove(); },
      });
      statusEl.remove();
      typing.remove(); paint();
      // Keep the full transcript (tool turns included) for the next request, but show the merged reply.
      const extra = res.messages.slice(history.length);
      messages.pop();
      extra.forEach((m, i) => { m.hidden = true; m.uiOnly = false; });
      messages.push(...extra.slice(0, -1));
      const finalMsg = extra[extra.length - 1] || { role: 'assistant', content: am.content };
      // The model keeps seeing only its own last step (earlier steps are in the hidden messages);
      // the merged text of every step is just what the chat shows.
      Object.assign(finalMsg, { hidden: false, display: am.content, thinking: am.thinking, tools: am.tools, engine: am.engine });
      messages.push(finalMsg);
      learn.signal(changed ? 'ai.change' : 'ai.reply');
    } catch (e) {
      typing.remove(); statusEl.remove();
      if (e.name === 'AbortError' || /abort/i.test(e.message)) { am.content += am.content ? '\n\n_Stopped._' : '_Stopped._'; }
      else {
        // Shown in the chat, but never sent back to the model as if it had said it.
        am.content += (am.content ? '\n\n' : '') + '⚠ ' + e.message; am.error = true; am.uiOnly = true;
      }
      paint();
    } finally {
      busy = false; ctrl = null; sendBtn.classList.remove('hidden'); stopBtn.classList.add('hidden');
      opts.onChange?.(messages); render();
    }
  }

  function askApproval(body, call, tool, applyAll) {
    return new Promise((resolve) => {
      const card = h('div.approve-card',
        h('div.approve-head', icon('wand-sparkles', 14), h('span', 'AI suggests: ', h('strong', tool?.title || call.name))),
        tool?.preview ? tool.preview(call.args) : h('div.approve-sum', tool?.summarize?.(call.args) || JSON.stringify(call.args).slice(0, 300)),
        h('div.approve-actions',
          button({ label: 'Apply', icon: 'check', variant: 'primary', size: 'sm', onClick: () => { card.remove(); resolve(true); } }),
          button({ label: 'Apply all', size: 'sm', onClick: () => { applyAll.on = true; card.remove(); resolve(true); } }),
          button({ label: 'Skip', size: 'sm', variant: 'ghost', onClick: () => { card.remove(); resolve(false); } })));
      body.append(card); scroll();
    });
  }

  function offlineReply(text) {
    const am = { role: 'assistant', uiOnly: true, content: '' };
    const help = helpAnswer(text, commands.currentApp());
    const acts = interpret(text, commands.available());
    if (acts.length && acts[0].score > 0.9) { acts[0].run(); am.content = `Done: **${acts[0].title}**.`; }
    else if (help) am.content = help;
    else am.content = 'I can’t answer open questions until an AI model is set up. You can **download a free model that runs on this computer** (private, unlimited, works offline) or add a key for Claude, GPT or Gemini.\n\nI can still do things in Enterprise. Try “add a title that says Hello”, “make it brighter” or “how do I remove a green screen?”.';
    messages.push(am); render();
    if (!help && !(acts.length && acts[0].score > 0.9)) log.lastChild?.querySelector('.msg-body')?.append(h('div.row.wrap', { style: 'margin-top:8px' },
      button({ label: 'Set up free local AI', icon: 'cpu', variant: 'primary', size: 'sm', onClick: () => import('../core/shell.js').then(({ shell }) => shell.openSettings('ai')) }),
      ...acts.map((a) => button({ label: a.title, icon: a.icon, size: 'sm', onClick: () => a.run() }))));
  }

  return {
    el, input,
    ask(text) { submit(text); },
    clear() { ctrl?.abort(); messages = []; render(); opts.onChange?.(messages); },
    setMessages(m) { messages = [...m]; render(); },
    get messages() { return messages; },
    focus() { input.focus(); },
    render,
    setDraft(t) { input.value = t; autosize(); input.focus(); },
    addImage,
  };
}

/** Hide tool-call markup (used by local models) from the visible reply, including a block still streaming in. */
function visibleText(t) { return String(t).replace(/<tool\s+name="[\w.-]+"\s*>[\s\S]*?<\/tool>/g, '').replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '').replace(/<tool[\s\S]*$/, '').replace(/\n{3,}/g, '\n\n').trim(); }

export const DEFAULT_SYSTEM = `You are Enterprise AI, the assistant built into Enterprise, an all-in-one creative and productivity suite (video, effects, photo, 3D, audio, code, game engine, servers, documents, spreadsheets and slides).
Be warm, clear and genuinely useful. Prefer short answers with concrete steps; use Markdown (headings sparingly, lists, code blocks with a language tag).
When the user asks how to do something in Enterprise, explain the exact clicks. You help people create; you do not take over their work.`;
