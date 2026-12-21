// Enterprise Local AI: runs GGUF models on this computer with llama.cpp (node-llama-cpp).
// Exposes an OpenAI-compatible /v1/chat/completions stream so the app treats it like any provider.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export function createLLM({ modelsDir, log = console.log }) {
  let mod = null, llama = null, loadError = null;
  let model = null, context = null, sequence = null, loadedId = null, loading = null;
  const downloads = {};     // id -> {received, total, done, error, downloader}
  const manifestPath = path.join(modelsDir, 'enterprise-models.json');
  let queue = Promise.resolve();

  const readManifest = () => { try { return JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { return {}; } };
  const writeManifest = (m) => { fs.mkdirSync(modelsDir, { recursive: true }); fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2)); };

  async function engine() {
    if (llama) return llama;
    if (loadError) throw loadError;
    try {
      mod = await import('node-llama-cpp');
      llama = await mod.getLlama({ gpu: 'auto' }).catch(async (e) => { log('[llm] GPU init failed, using CPU:', e.message); return mod.getLlama({ gpu: false }); });
      log('[llm] llama.cpp ready, gpu =', llama.gpu);
      return llama;
    } catch (e) { loadError = e; throw e; }
  }

  async function status() {
    let available = true, reason = null, gpu = false;
    try { const l = await engine(); gpu = l.gpu; } catch (e) { available = false; reason = e.message; }
    const man = readManifest();
    const models = Object.entries(man).map(([id, m]) => ({ id, name: m.name, by: m.by, license: m.license, file: m.file, size: m.size, downloaded: fs.existsSync(m.file), loaded: id === loadedId }));
    const dl = {}; for (const [id, d] of Object.entries(downloads)) dl[id] = { received: d.received, total: d.total, done: d.done, error: d.error };
    return { available, reason, gpu, ram: os.totalmem(), modelsDir, models, downloads: dl, loaded: loadedId, context: context?.contextSize ?? null };
  }

  async function download({ id, uri, name, by, license }) {
    if (!id || !uri) throw new Error('Missing model id or address');
    if (downloads[id] && !downloads[id].done && !downloads[id].error) return { ok: true, already: true };
    await engine().catch(() => { });
    if (!mod) mod = await import('node-llama-cpp');
    await fsp.mkdir(modelsDir, { recursive: true });
    const d = downloads[id] = { received: 0, total: 0, done: false, error: null };
    (async () => {
      try {
        const downloader = await mod.createModelDownloader({ modelUri: uri, dirPath: modelsDir, onProgress: ({ totalSize, downloadedSize }) => { d.total = totalSize; d.received = downloadedSize; } });
        d.downloader = downloader; d.total = downloader.totalSize;
        const file = await downloader.download();
        const man = readManifest(); man[id] = { name: name || path.basename(file), by, license, uri, file, size: fs.statSync(file).size, added: Date.now() }; writeManifest(man);
        d.done = true; log('[llm] downloaded', id, '→', file);
      } catch (e) { d.error = /abort|cancel/i.test(e.message) ? 'Cancelled' : e.message; log('[llm] download failed', id, e.message); }
    })();
    return { ok: true };
  }

  async function cancel(id) { const d = downloads[id]; if (d?.downloader) await d.downloader.cancel().catch(() => { }); if (d) d.error = 'Cancelled'; return { ok: true }; }

  async function remove(id) {
    if (loadedId === id) await unload();
    const man = readManifest(); const m = man[id];
    if (m?.file && m.file.startsWith(modelsDir)) await fsp.rm(m.file, { force: true });
    delete man[id]; writeManifest(man); delete downloads[id];
    return { ok: true };
  }

  async function importFile(file) {
    if (!file || !/\.gguf$/i.test(file) || !fs.existsSync(file)) throw new Error('Choose a .gguf model file.');
    const id = 'file-' + path.basename(file, '.gguf').toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 60);
    const man = readManifest(); man[id] = { name: path.basename(file), file, size: fs.statSync(file).size, added: Date.now(), external: true }; writeManifest(man);
    return { ok: true, id };
  }

  async function load(id) {
    if (loadedId === id && model) return;
    if (loading) await loading.catch(() => { });
    if (loadedId === id && model) return;
    const man = readManifest(); const m = man[id];
    if (!m || !fs.existsSync(m.file)) throw new Error('That model is not downloaded. Open Settings → AI models & keys.');
    loading = (async () => {
      await unload();
      const l = await engine();
      log('[llm] loading', m.file);
      model = await l.loadModel({ modelPath: m.file });
      // As much memory as this computer can spare, up to 16K tokens (llama.cpp picks the size that fits).
      context = await model.createContext({ contextSize: { min: 2048, max: 16384 } });
      // One long-lived sequence: llama.cpp reuses the part of the conversation it has already read,
      // so a follow-up message only processes the new text instead of the whole chat again.
      sequence = context.getSequence();
      loadedId = id;
      log('[llm] context size', context.contextSize, 'tokens');
    })();
    try { await loading; } finally { loading = null; }
  }

  async function unload() {
    try { sequence?.dispose(); } catch { }
    try { await context?.dispose(); } catch { }
    try { await model?.dispose(); } catch { }
    sequence = null; context = null; model = null; loadedId = null;
    return { ok: true };
  }

  function openaiModels() {
    const man = readManifest();
    return { object: 'list', data: Object.keys(man).filter((id) => fs.existsSync(man[id].file)).map((id) => ({ id, object: 'model', owned_by: man[id].by || 'local' })) };
  }

  /** OpenAI-compatible streaming chat completions. */
  function chatCompletions(body, res) {
    const run = async () => {
      const man = readManifest();
      let id = body.model; if (!man[id]) id = loadedId || Object.keys(man).find((k) => fs.existsSync(man[k].file));
      const write = (obj) => res.write('data: ' + JSON.stringify(obj) + '\n\n');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      try {
        if (!id) throw new Error('No local model downloaded yet.');
        await load(id);
        const msgs = body.messages || [];
        const textOf = (c) => Array.isArray(c) ? c.map((p) => p.type === 'text' ? p.text : '[image omitted: this local model cannot see images]').join('\n') : String(c ?? '');
        const system = msgs.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n\n');
        const convo = msgs.filter((m) => m.role !== 'system');
        let last = convo.pop(); if (!last || last.role !== 'user') { if (last) convo.push(last); last = { role: 'user', content: 'Continue.' }; }
        const turns = [];
        for (const m of convo) {
          if (m.role === 'user' || m.role === 'tool') turns.push({ type: 'user', text: (m.role === 'tool' ? 'Tool result:\n' : '') + textOf(m.content) });
          else if (m.role === 'assistant') turns.push({ type: 'model', text: textOf(m.content) });
        }
        const ctrl = new AbortController(); res.on('close', () => ctrl.abort());
        const created = Math.floor(Date.now() / 1000); const cid = 'chatcmpl-' + Date.now().toString(36);
        let streamed = false;
        const opts = { signal: ctrl.signal, stopOnAbortSignal: true, temperature: body.temperature ?? 0.7, onTextChunk: (t) => { streamed = true; write({ id: cid, object: 'chat.completion.chunk', created, model: id, choices: [{ index: 0, delta: { content: t }, finish_reason: null }] }); } };
        if (body.response_format?.type === 'json_object') opts.grammar = await llama.getGrammarFor('json');
        // Fit the chat into the model's memory with exact token counts. If llama.cpp still runs out of room
        // (its chat template adds a few tokens per message), try once more with a tighter fit.
        for (let attempt = 0; ; attempt++) {
          const fit = fitChatHistory({ system, turns, lastText: textOf(last.content), maxTokens: body.max_tokens, factor: attempt ? 0.6 : 1, ctxSize: context.contextSize, count: (t) => (t ? model.tokenize(t).length : 0) });
          if (fit.dropped || fit.clipped) log(`[llm] fitted chat into ${context.contextSize} tokens: ${fit.dropped} older messages left out, ${fit.clipped} shortened`);
          if (!sequence || sequence.disposed) sequence = context.getSequence();
          const session = new mod.LlamaChatSession({ contextSequence: sequence, autoDisposeSequence: false });
          try {
            session.setChatHistory(fit.history);
            // A reply longer than the room left makes llama.cpp drop the oldest messages as it goes, so it is not cut off.
            await session.prompt(fit.last, { ...opts, maxTokens: body.max_tokens || undefined });
            break;
          } catch (e) {
            if (attempt === 0 && !streamed && !ctrl.signal.aborted && isContextError(e)) { log('[llm] context overflow, retrying with a shorter history:', e.message); continue; }
            throw isContextError(e) ? new Error(`This conversation does not fit in the local model's memory (${context.contextSize} tokens), even after leaving out older messages. Start a new chat, or send a shorter message. (${e.message})`) : e;
          } finally { session.dispose({ disposeSequence: false }); }
        }
        write({ id: cid, object: 'chat.completion.chunk', created, model: id, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
        res.write('data: [DONE]\n\n');
      } catch (e) {
        write({ error: { message: e.message } });
      }
      res.end();
    };
    queue = queue.then(run, run); // one generation at a time on a single context
    return queue;
  }

  const isContextError = (e) => /context|sequence|compress chat history|too small|too long|free up space/i.test(String(e?.message || e));

  async function dispose() { await unload(); try { await llama?.dispose(); } catch { } }

  return { status, download, cancel, remove, importFile, load, unload, openaiModels, chatCompletions, dispose };
}

/**
 * Choose what to send: the system prompt, the newest messages that fit, and the new message, counting real tokens.
 * Messages too long to keep whole are cut in the middle. Returns the chat history for llama.cpp, the prompt
 * text, how many tokens are left for the reply, and what was left out.
 */
export function fitChatHistory({ system, turns, lastText, maxTokens, factor = 1, ctxSize, count }) {
  const PER = 12; // chat-template tokens around each message
  const reserve = Math.min(Math.max(512, maxTokens || Math.floor(ctxSize * 0.25)), Math.floor(ctxSize * 0.4)); // room for the reply
  const budget = Math.max(256, Math.floor((ctxSize - reserve - 64) * factor));
  let clipped = 0;
  const shrink = (text, maxTok) => {
    const n = count(text); if (n <= maxTok) return text;
    clipped++;
    let chars = Math.max(80, Math.floor((text.length * maxTok) / n * 0.92));
    for (let i = 0; i < 8; i++) {
      const head = Math.floor(chars * 0.7), tail = chars - head;
      const t = text.slice(0, head) + `\n…[${text.length - head - tail} characters left out to fit in memory]…\n` + text.slice(text.length - tail);
      if (count(t) <= maxTok || chars <= 80) return t;
      chars = Math.floor(chars * 0.8);
    }
    return text.slice(0, Math.max(40, maxTok));
  };
  let sys = system || '';
  if (sys && count(sys) + PER > budget * 0.45) sys = shrink(sys, Math.floor(budget * 0.45) - PER);
  const sysTok = sys ? count(sys) + PER + 24 : 0; // + room for the note below
  let last = lastText || 'Continue.';
  const lastMax = Math.max(64, budget - sysTok - PER);
  if (count(last) + PER > lastMax) last = shrink(last, lastMax - PER);
  let room = budget - sysTok - (count(last) + PER);
  const kept = []; let dropped = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    let text = turns[i].text; let tok = count(text) + PER;
    const cap = Math.max(48, Math.floor(room * 0.5)); // one earlier message may use at most half of what is left
    if (tok > cap && room > 2 * (PER + 48)) { text = shrink(text, cap - PER); tok = count(text) + PER; }
    if (tok > room) { dropped = i + 1; break; }
    kept.unshift({ ...turns[i], text }); room -= tok;
  }
  while (kept.length && kept[0].type === 'model') { kept.shift(); dropped++; } // start with the user
  const history = [];
  if (sys || dropped) history.push({ type: 'system', text: (sys ? sys + '\n\n' : '') + (dropped ? 'Note: earlier messages of this conversation were left out to fit in memory.' : '') });
  for (const t of kept) history.push(t.type === 'model' ? { type: 'model', response: [t.text] } : { type: 'user', text: t.text });
  const used = budget - Math.max(0, room);
  return { history, last, room: Math.max(64, ctxSize - used - 32), dropped, clipped };
}
