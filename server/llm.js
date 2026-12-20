// Enterprise Local AI: runs GGUF models on this computer with llama.cpp (node-llama-cpp).
// Exposes an OpenAI-compatible /v1/chat/completions stream so the app treats it like any provider.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export function createLLM({ modelsDir, log = console.log }) {
  let mod = null, llama = null, loadError = null;
  let model = null, context = null, loadedId = null, loading = null;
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
    return { available, reason, gpu, ram: os.totalmem(), modelsDir, models, downloads: dl, loaded: loadedId };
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
      context = await model.createContext({ contextSize: { min: 2048, max: 16384 } });
      loadedId = id;
    })();
    try { await loading; } finally { loading = null; }
  }

  async function unload() {
    try { await context?.dispose(); } catch { }
    try { await model?.dispose(); } catch { }
    context = null; model = null; loadedId = null;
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
        const history = [];
        if (system) history.push({ type: 'system', text: system });
        for (const m of convo) {
          if (m.role === 'user' || m.role === 'tool') history.push({ type: 'user', text: (m.role === 'tool' ? 'Tool result:\n' : '') + textOf(m.content) });
          else if (m.role === 'assistant') history.push({ type: 'model', response: [textOf(m.content)] });
        }
        const sequence = context.getSequence();
        const session = new mod.LlamaChatSession({ contextSequence: sequence });
        session.setChatHistory(history);
        const ctrl = new AbortController(); res.on('close', () => ctrl.abort());
        const created = Math.floor(Date.now() / 1000); const cid = 'chatcmpl-' + Date.now().toString(36);
        const opts = { signal: ctrl.signal, stopOnAbortSignal: true, maxTokens: body.max_tokens || undefined, temperature: body.temperature ?? 0.7, onTextChunk: (t) => write({ id: cid, object: 'chat.completion.chunk', created, model: id, choices: [{ index: 0, delta: { content: t }, finish_reason: null }] }) };
        if (body.response_format?.type === 'json_object') opts.grammar = await llama.getGrammarFor('json');
        try { await session.prompt(textOf(last.content), opts); }
        finally { session.dispose?.(); try { sequence.dispose(); } catch { } }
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

  async function dispose() { await unload(); try { await llama?.dispose(); } catch { } }

  return { status, download, cancel, remove, importFile, load, unload, openaiModels, chatCompletions, dispose };
}
