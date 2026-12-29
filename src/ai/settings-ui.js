// Settings → AI models & keys.
import { h, clear, fmtBytes } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, textInput, select, toggle, field, toast, badge, spinner, section, confirmDialog, num } from '../core/ui.js';
import { platform } from '../core/platform.js';
import { settings } from '../core/settings.js';
import { ai, modelLabel } from './ai.js';
import { PROVIDERS, LOCAL_CATALOG, PURPOSES } from './providers.js';
import { ML_MODELS, mlBundled } from './ml.js';

export function renderAISettings(root) {
  root.append(
    h('h3', 'Enterprise Local AI'),
    h('p.muted', 'Run open AI models directly on this computer with llama.cpp. Private, free and without limits, and they work offline after a one-time download. Models are made by their listed authors and keep their own licenses.'),
    localSection(),
    h('h3', 'Enterprise Image AI'),
    h('p.muted', 'Makes and edits pictures directly on this computer with stable-diffusion.cpp: Generate image, Generative fill and Restyle in Photo, and pictures in Design, Video, Effects, 3D and Chat. Private, free, without limits, and offline.'),
    imageSection(),
    h('h3', `Also found on ${platform.service ? 'this computer' : 'this device'}`),
    detectedSection(),
    h('h3', 'Bring your own key'),
    h('p.muted', `Keys are stored only on ${platform.service ? 'this computer' : 'this device'} and sent only to the provider they belong to.`),
    cloudSection(),
    h('h3', 'Which model does what'),
    defaultsSection(),
    h('h3', 'On-device vision and audio models'),
    onDeviceNote(),
    h('div.stack', [{ name: 'Smart Select (object detectors and interactive segmenter)', by: 'Google MediaPipe', license: 'Apache-2.0', size: '46 MB' }, ...Object.values(ML_MODELS)]
      .map((m) => h('div.info-row', h('span', m.name, h('span.dim', '  by ' + m.by + ' · ' + m.license)), h('span.muted', m.size)))),
  );
}

/** These models come with the installers; only a copy run from source without them downloads them once. */
function onDeviceNote() {
  const where = platform.service ? 'this computer' : 'this device';
  const p = h('p.muted', `These come with Enterprise and run on ${where}: nothing to download, and they work offline.`);
  mlBundled().then((ok) => { if (!ok) p.textContent = `This copy of Enterprise runs from source without the model files, so they download automatically the first time you use them (internet needed once), then run on ${where}. The installers include them.`; });
  return p;
}

/* ---------- Local models ---------- */
function localSection() {
  const wrap = h('div.stack');
  if (!platform.service) { wrap.append(h('div.ai-note', icon('info', 16), h('span', 'These models run in the Enterprise desktop app for Windows, macOS and Linux. Here, add a key from an AI provider below; the on-device vision and audio tools work without one.'))); return wrap; }
  let timer;
  const draw = async () => {
    let st;
    try { st = await platform.api('/api/llm/status'); } catch (e) { clear(wrap).append(h('div.ai-note.warn', icon('triangle-alert', 16), h('span', 'Could not reach the local AI service: ' + e.message))); return; }
    clear(wrap);
    if (!st.available) wrap.append(h('div.ai-note.warn', icon('triangle-alert', 16), h('span', 'The llama.cpp engine could not start on this computer: ' + (st.reason || 'unknown reason') + '. You can still use Ollama, LM Studio or a cloud key.')));
    else wrap.append(h('div.ai-note', icon('cpu', 16), h('span', `Engine ready · ${st.gpu ? 'GPU acceleration: ' + st.gpu : 'running on CPU'} · ${fmtBytes(st.ram || 0)} memory · models folder: `, h('code', st.modelsDir || ''))));
    const byId = new Map((st.models || []).map((m) => [m.id, m]));
    const rows = [...LOCAL_CATALOG.map((c) => ({ ...c, ...(byId.get(c.id) || {}) })), ...(st.models || []).filter((m) => !LOCAL_CATALOG.some((c) => c.id === m.id))];
    for (const m of rows) {
      const dl = st.downloads?.[m.id];
      const status = dl && !dl.done && !dl.error
        ? h('div.row', spinner(14), h('span.small', dl.total ? `${Math.round((dl.received / dl.total) * 100)}% of ${fmtBytes(dl.total)}` : 'Starting…'), button({ label: 'Cancel', size: 'sm', variant: 'ghost', onClick: () => platform.api('/api/llm/cancel', { id: m.id }).then(draw) }))
        : m.downloaded
          ? h('div.row', m.loaded ? badge('Loaded', 'ok') : badge('Downloaded', 'accent'),
            button({ label: 'Use for chat', size: 'sm', onClick: () => { settings.set('ai.default.chat', 'local:' + m.id); toast(m.name + ' will answer chat'); ai.detect(); } }),
            button({ label: 'Use for code', size: 'sm', onClick: () => { settings.set('ai.default.code', 'local:' + m.id); toast(m.name + ' will help with code'); ai.detect(); } }),
            button({ icon: 'trash-2', title: 'Delete model', size: 'sm', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Delete ' + m.name + '?', message: 'The model file will be removed from this computer. You can download it again later.', okLabel: 'Delete', danger: true })) { await platform.api('/api/llm/delete', { id: m.id }); ai.detect(); draw(); } } }))
          : h('div.row', dl?.error ? h('span.small', { style: 'color:var(--danger)' }, dl.error) : null, button({ label: m.size ? `Download (${m.size} GB)` : 'Download', icon: 'download', size: 'sm', variant: 'primary', onClick: async () => { try { await platform.api('/api/llm/download', { id: m.id, uri: m.uri, name: m.name, by: m.by, license: m.license }); draw(); } catch (e) { toast(e.message, { kind: 'error' }); } } }));
      wrap.append(h('div.model-row', h('div.model-info', h('div.model-name', m.name || m.id), h('div.small.muted', [m.by, m.license, m.good, m.ram ? `needs ~${m.ram} GB RAM` : ''].filter(Boolean).join(' · '))), status));
    }
    const custom = textInput({ placeholder: 'hf:user/repo/model-Q4_K_M.gguf or https://…/model.gguf' });
    wrap.append(h('div.row', custom, button({ label: 'Download', icon: 'download', onClick: async () => {
      const uri = custom.value.trim(); if (!uri) return;
      const id = 'custom-' + uri.split('/').pop().replace(/\.gguf$/i, '').toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 60);
      try { await platform.api('/api/llm/download', { id, uri, name: uri.split('/').pop() }); draw(); } catch (e) { toast(e.message, { kind: 'error' }); }
    } }), platform.desktop?.pickFile ? button({ label: 'Add .gguf file…', icon: 'folder-open', onClick: async () => {
      const path = await platform.desktop.pickFile({ filters: [{ name: 'GGUF model', extensions: ['gguf'] }] }); if (!path) return;
      try { await platform.api('/api/llm/import', { path }); ai.detect(); draw(); } catch (e) { toast(e.message, { kind: 'error' }); }
    } }) : null));
    const active = Object.values(st.downloads || {}).some((d) => !d.done && !d.error);
    clearTimeout(timer); if (active && wrap.isConnected) timer = setTimeout(() => { draw(); if (!active) ai.detect(); }, 1000);
    if (!active) ai.detect();
  };
  draw();
  return wrap;
}

/* ---------- On-device image models ---------- */
function imageSection() {
  const wrap = h('div.stack');
  if (!platform.service) { wrap.append(h('div.ai-note', icon('info', 16), h('span', 'Pictures are made on the computer in the Enterprise desktop app for Windows, macOS and Linux. Here, add an OpenAI, Gemini or Stability key below to make pictures.'))); return wrap; }
  let timer;
  const draw = async () => {
    let st;
    try { st = await platform.api('/api/image/status'); } catch (e) { clear(wrap).append(h('div.ai-note.warn', icon('triangle-alert', 16), h('span', 'Could not reach the image engine: ' + e.message))); return; }
    clear(wrap);
    if (!st.available) wrap.append(h('div.ai-note.warn', icon('triangle-alert', 16), h('span', st.reason)));
    else {
      const dev = st.engine?.cpuOnly ? 'the processor (the graphics card did not work with it)'
        : st.devices?.gpu ? `the graphics card (${st.devices.gpu})` : st.devices ? 'the processor (no graphics card found), so each picture takes a few minutes' : '';
      wrap.append(h('div.ai-note', icon('image', 16), h('span', `Image engine ready${st.running ? ' and loaded' : ' (starts when you make a picture, stops when idle)'}${dev ? '. Pictures are made by ' + dev + '.' : ''}`)));
    }
    for (const m of st.models || []) {
      const d = m.download;
      const busy = d && !d.done && !d.error;
      const isDefault = st.default === m.id;
      const status = busy
        ? h('div.row', spinner(14), h('span.small', d.total ? `${Math.round((d.received / d.total) * 100)}% of ${fmtBytes(d.total)}` : 'Starting…'), button({ label: 'Cancel', size: 'sm', variant: 'ghost', onClick: () => platform.api('/api/image/download-cancel', { id: m.id }).then(draw) }))
        : m.ready
          ? h('div.row', m.bundled ? badge('Built in', 'ok') : badge('Downloaded', 'accent'), isDefault ? badge('Used by Automatic', '') : null,
            button({ label: 'Use for pictures', size: 'sm', onClick: () => { settings.set('ai.default.image', 'localimage:' + m.id); toast(m.name + ' will make pictures'); ai.detect(); draw(); } }),
            m.bundled ? null : button({ icon: 'trash-2', title: 'Delete model', size: 'sm', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Delete ' + m.name + '?', message: 'Its files will be removed from this computer. You can download it again later.', okLabel: 'Delete', danger: true })) { await platform.api('/api/image/delete', { id: m.id }); ai.detect(); draw(); } } }))
          : h('div.row', d?.error ? h('span.small', { style: 'color:var(--danger)' }, d.error) : null,
            button({ label: `Download (${(m.bytes / 1e9).toFixed(1)} GB)`, icon: 'download', size: 'sm', variant: 'primary', onClick: async () => { try { await platform.api('/api/image/download', { id: m.id }); draw(); } catch (e) { toast(e.message, { kind: 'error' }); } } }));
      const info = h('div.model-info', h('div.model-name', m.name, !m.ready && st.suggested === m.id ? h('span.badge.ok', { style: 'margin-left:6px' }, 'Suggested for this computer') : null), h('div.small.muted', [m.by, m.license, m.about].filter(Boolean).join(' · ')),
        m.licenseUrl ? h('a.small', { href: m.licenseUrl, target: '_blank', rel: 'noopener' }, 'License') : null);
      wrap.append(h('div.model-row', info, status));
    }
    const active = (st.models || []).some((m) => m.download && !m.download.done && !m.download.error);
    clearTimeout(timer); if (active && wrap.isConnected) timer = setTimeout(draw, 1000);
    if (!active) ai.detect();
  };
  draw();
  return wrap;
}

/** How much the model can hold at once. Long chats are shortened to fit, so this should match the server. */
function contextField(pid) {
  const c = ai.config(pid);
  const hint = pid === 'custom' ? 'Match your server’s context size. Longer chats are shortened to fit.' : `Match the context length the model is loaded with in ${PROVIDERS[pid].name} (4096 unless you changed it). Longer chats are shortened to fit.`;
  return field('Context length (tokens)', h('div.row', num({ value: c.context || (pid === 'custom' ? 8192 : 4096), min: 1024, max: 2000000, step: 1024, width: 110, onChange: (v) => ai.setConfig(pid, { context: v }) }), h('span.small.muted', hint)), { inline: false });
}

function detectedSection() {
  const wrap = h('div.stack', h('div.muted', 'Looking…'));
  ai.detect().then(() => {
    clear(wrap);
    for (const pid of ['ollama', 'lmstudio']) {
      const p = PROVIDERS[pid]; const found = ai.detected[pid] || [];
      wrap.append(h('div.model-row', h('div.model-info', h('div.model-name', p.name), h('div.small.muted', found.length ? `${found.length} model${found.length > 1 ? 's' : ''}: ${found.slice(0, 4).join(', ')}${found.length > 4 ? '…' : ''}` : 'Not running. ' + p.desc)),
        found.length ? badge('Connected', 'ok') : button({ label: 'Get it', icon: 'external-link', size: 'sm', variant: 'ghost', onClick: () => platform.openExternal(p.site) })));
      if (found.length) wrap.append(contextField(pid));
    }
  });
  return wrap;
}

/* ---------- Cloud keys ---------- */
function cloudSection() {
  const wrap = h('div.stack');
  for (const [pid, p] of Object.entries(PROVIDERS)) {
    if (pid === 'local' || pid === 'localimage' || pid === 'ollama' || pid === 'lmstudio') continue;
    const c = ai.config(pid);
    const statusBadge = h('span');
    const setBadge = () => clear(statusBadge).append(ai.ready(pid) ? badge('On', 'ok') : badge('Off'));
    setBadge();
    const body = h('div.stack');
    if (p.needsKey) body.append(field('API key', h('div.row.grow', textInput({ type: 'password', value: c.key || '', placeholder: 'Paste your ' + p.name + ' key', onChange: (v) => { ai.setConfig(pid, { key: v.trim() }); setBadge(); } }), p.keyUrl ? button({ label: 'Get a key', icon: 'external-link', size: 'sm', variant: 'ghost', onClick: () => platform.openExternal(p.keyUrl) }) : null), { inline: false }));
    if (p.editableUrl || pid === 'custom') body.append(field('Server address', textInput({ value: c.baseUrl || p.baseUrl || '', placeholder: 'http://127.0.0.1:8080/v1', onChange: (v) => ai.setConfig(pid, { baseUrl: v.trim() }) }), { inline: false }));
    if (!p.needsKey) body.append(field('Enabled', toggle({ value: !!c.enabled, onChange: (v) => { ai.setConfig(pid, { enabled: v }); setBadge(); } })));
    if (pid === 'custom') body.append(contextField(pid));
    if (p.caps.includes('chat')) {
      const models = c.models?.length ? c.models : p.models || [];
      const sel = select({ options: models.length ? models.map((m) => ({ value: m, label: modelLabel(pid, m) })) : [{ value: '', label: '(fetch the list or type below)' }], value: c.model || p.defaultModel, onChange: (v) => ai.setConfig(pid, { model: v }) });
      const custom = textInput({ placeholder: 'or type a model name', value: models.includes(c.model) ? '' : c.model || '', onChange: (v) => v.trim() && ai.setConfig(pid, { model: v.trim() }) });
      body.append(field('Model', h('div.row.grow', sel, button({ label: 'Fetch list', icon: 'refresh-cw', size: 'sm', onClick: async () => {
        try {
          const style = p.style === 'anthropic' ? 'anthropic' : p.style === 'gemini' ? 'gemini' : 'openai';
          const mod = await import(`./adapters/${style}.js`);
          const list = await mod.listModels({ key: ai.config(pid).key, baseUrl: (ai.config(pid).baseUrl || p.baseUrl || '').replace(/\/$/, ''), headers: {} });
          ai.setConfig(pid, { models: list }); sel.setOptions(list.map((m) => ({ value: m, label: modelLabel(pid, m) })), ai.config(pid).model || p.defaultModel); toast(`Found ${list.length} models`, { kind: 'ok' });
        } catch (e) { toast(e.message, { kind: 'error' }); }
      } })), { inline: false }), custom);
      body.append(h('div.row', button({ label: 'Test', icon: 'play', size: 'sm', onClick: async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { const t = await ai.complete('Reply with exactly: Enterprise is connected.', { engine: pid + ':' + (ai.config(pid).model || p.defaultModel), purpose: 'fast', maxTokens: 50 }); toast(t.slice(0, 120) || 'Connected', { kind: 'ok' }); }
        catch (err) { toast(err.message, { kind: 'error', ms: 8000 }); } finally { b.disabled = false; }
      } })));
    }
    if (p.desc) body.prepend(h('p.muted.small', p.desc));
    const sec = section(h('span.row', p.name, statusBadge), body, { open: false });
    wrap.append(sec);
  }
  return wrap;
}

function defaultsSection() {
  const wrap = h('div.stack');
  for (const [purpose, info] of Object.entries(PURPOSES)) {
    const list = ai.engines(purpose);
    const opts = [{ value: 'auto', label: 'Automatic (best available)' }, ...list.map((e) => ({ value: e.id, label: `${e.label} · ${e.providerName}` }))];
    if (purpose === 'stt') opts.push({ value: 'local-whisper', label: 'Whisper on this computer' });
    wrap.append(field(info.label, select({ options: opts, value: settings.get('ai.default.' + purpose) || 'auto', onChange: (v) => { settings.set('ai.default.' + purpose, v); ai.detect(); } })));
  }
  return wrap;
}
