// Enterprise Server: host websites and games, run server programs with live logs, and start a multiplayer relay.
import { h, clear, injectCSS, fmtBytes, fmtDate, escapeHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, modal, ask, confirmDialog, toast, toggle, field, textInput, textArea, emptyState, select } from '../core/ui.js';
import { bus } from '../core/bus.js';

const CSS = `
.sv { display: grid; grid-template-columns: 220px minmax(0, 1fr); height: 100%; min-height: 0; }
.sv-nav { background: var(--bg-1); border-right: 1px solid var(--line); padding: 10px 8px; display: flex; flex-direction: column; gap: 2px; }
.sv-nav button { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border-radius: 8px; border: 0; background: none; color: var(--text-2); font: inherit; font-size: 13px; cursor: pointer; text-align: left; }
.sv-nav button:hover { background: var(--bg-3); color: var(--text); } .sv-nav button.on { background: rgba(var(--accent-rgb), .16); color: var(--text); }
.sv-nav .count { margin-left: auto; font-size: 11px; background: var(--bg-3); border-radius: 10px; padding: 1px 7px; color: var(--text-2); }
.sv-main { overflow-y: auto; padding: 22px 26px 40px; min-height: 0; }
@media (max-width: 760px) { .sv { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); } .sv-nav { flex-direction: row; overflow-x: auto; scrollbar-width: none; border-right: 0; border-bottom: 1px solid var(--line); padding: 6px 8px; } .sv-nav button { flex: none; } .sv-main { padding: 16px 14px 32px; } .sv-cards { grid-template-columns: minmax(0, 1fr); } }
.sv-main h2 { margin: 0 0 4px; font-size: 20px; } .sv-sub { color: var(--text-2); margin-bottom: 18px; max-width: 760px; line-height: 1.5; }
.sv-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; margin-bottom: 22px; }
.sv-card { background: var(--bg-1); border: 1px solid var(--line); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.sv-card .ic { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .16); color: var(--accent); }
.sv-card b { font-size: 14px; } .sv-card span { color: var(--text-2); font-size: 12.5px; line-height: 1.45; }
.sv-list { display: flex; flex-direction: column; gap: 10px; }
.sv-item { background: var(--bg-1); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.sv-item-h { display: flex; align-items: center; gap: 10px; }
.sv-item-h b { font-size: 14px; } .sv-item-h .grow { flex: 1; min-width: 0; }
.sv-dot { width: 9px; height: 9px; border-radius: 50%; background: #9aa1ab; flex: none; } .sv-dot.on { background: #30c46c; box-shadow: 0 0 0 3px rgba(48,196,108,.2); } .sv-dot.err { background: #e5484d; }
.sv-url { display: flex; align-items: center; gap: 6px; font: 12.5px var(--mono); color: var(--text-2); }
.sv-url code { background: var(--bg-3); padding: 3px 8px; border-radius: 6px; color: var(--text); }
.sv-logs { background: #0d0f13; color: #d5d8de; font: 12px/1.55 var(--mono); border-radius: 10px; padding: 10px 12px; height: 300px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
.sv-logs .err { color: #ff8a8a; } .sv-logs .sys { color: #8ab4ff; }
.sv-table { width: 100%; border-collapse: collapse; font-size: 13px; } .sv-table td { padding: 7px 10px; border-bottom: 1px solid var(--line); } .sv-table td:first-child { color: var(--text-2); width: 40%; }
.sv-tpl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sv-tpl button { text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 2px; }
.sv-tpl button:hover { border-color: var(--accent); } .sv-tpl small { color: var(--text-2); }
`;

const PROGRAM_TEMPLATES = [
  { name: 'Node.js website', desc: 'A tiny web server on port 3000', cmd: 'node server.js', files: { 'server.js': "const http = require('http');\nconst server = http.createServer((req, res) => {\n  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });\n  res.end('<h1>Hello from Enterprise Server!</h1><p>You asked for ' + req.url + '</p>');\n});\nserver.listen(3000, () => console.log('Running at http://localhost:3000'));\n" } },
  { name: 'Node.js JSON API', desc: 'A to-do API with GET and POST on port 3001', cmd: 'node api.js', files: { 'api.js': "const http = require('http');\nconst todos = [{ id: 1, text: 'Try Enterprise Server', done: false }];\nhttp.createServer((req, res) => {\n  res.setHeader('content-type', 'application/json');\n  res.setHeader('access-control-allow-origin', '*');\n  if (req.method === 'GET' && req.url === '/todos') return res.end(JSON.stringify(todos));\n  if (req.method === 'POST' && req.url === '/todos') {\n    let body = '';\n    req.on('data', (c) => (body += c));\n    req.on('end', () => { const t = { id: todos.length + 1, done: false, ...JSON.parse(body || '{}') }; todos.push(t); res.end(JSON.stringify(t)); });\n    return;\n  }\n  res.statusCode = 404; res.end(JSON.stringify({ error: 'Try GET /todos' }));\n}).listen(3001, () => console.log('API running at http://localhost:3001/todos'));\n" } },
  { name: 'Python website', desc: 'Python’s built-in server on port 8000', cmd: 'python3 -m http.server 8000', winCmd: 'python -m http.server 8000', files: { 'index.html': '<!DOCTYPE html><html><body style="font-family:system-ui;padding:40px"><h1>Hello from Python!</h1><p>Edit index.html and refresh.</p></body></html>' } },
  { name: 'Python script that keeps running', desc: 'Prints the time every 2 seconds', cmd: 'python3 -u clock.py', winCmd: 'python -u clock.py', files: { 'clock.py': 'import time\nwhile True:\n    print("Tick", time.strftime("%H:%M:%S"))\n    time.sleep(2)\n' } },
];

export default async function create(ctx) {
  injectCSS('server-app', CSS);
  const { project, shell, platform, settings } = ctx;
  let section = 'overview', sites = [], procs = [], relay = { running: false }, info = null, tools = null, llm = null, selProc = null, logLines = [], logSince = 0, visible = false, timer = null;
  const api = (p, body) => platform.api(p, body);
  const nav = h('nav.sv-nav'); const main = h('div.sv-main'); const el = h('div.sv', nav, main);
  const SECTIONS = [['overview', 'Overview', 'layout-dashboard'], ['sites', 'Websites & games', 'globe'], ['programs', 'Programs', 'terminal'], ['multiplayer', 'Multiplayer', 'users'], ['computer', 'This computer', 'cpu']];

  async function refresh(full) {
    if (!platform.service) return;
    try {
      const [s, p, r] = await Promise.all([api('/api/host/list'), api('/api/proc/list'), api('/api/relay/status')]); sites = s; procs = p; relay = r;
      if (full || !info) { [info, tools] = await Promise.all([api('/api/info'), api('/api/tools')]); api('/api/llm/status').then((x) => { llm = x; if (section === 'computer') render(); }).catch(() => { }); }
      if (selProc) { const lg = await api(`/api/proc/logs?id=${encodeURIComponent(selProc)}&since=${logSince}`); for (const l of lg.lines) logLines.push(l); if (lg.lines.length) logSince = lg.lines[lg.lines.length - 1].n; if (logLines.length > 3000) logLines.splice(0, logLines.length - 3000); }
    } catch (e) { console.warn(e); }
    renderNav(); if (!document.activeElement?.closest?.('.sv-main input, .sv-main textarea')) render(); else updateLogs();
  }
  function renderNav() {
    clear(nav).append(...SECTIONS.map(([id, label, ic]) => h('button', { class: section === id ? 'on' : '', type: 'button', onclick: () => { section = id; render(); renderNav(); } }, icon(ic, 16), label,
      id === 'sites' && sites.length ? h('span.count', sites.length) : id === 'programs' && procs.some((p) => p.running) ? h('span.count', procs.filter((p) => p.running).length) : id === 'multiplayer' && relay.running ? h('span.count', 'on') : null)));
  }
  const card = (ic, title, text, action) => h('div.sv-card', h('div.ic', icon(ic, 18)), h('b', title), h('span', text), action);
  const urlRow = (u) => h('div.sv-url', h('code', u), iconBtn('copy', 'Copy address', () => { navigator.clipboard?.writeText(u); toast('Copied', { ms: 900 }); }, { size: 'sm' }), iconBtn('external-link', 'Open in browser', () => platform.openExternal(u), { size: 'sm' }));

  function render() {
    clear(main);
    if (!platform.service) { main.append(emptyState({ icon: 'server', title: 'Enterprise Server needs the desktop app', text: 'Hosting websites, running programs and the multiplayer relay use the small local service built into the Enterprise desktop app for Windows, macOS and Linux.' })); return; }
    if (section === 'overview') {
      main.append(h('h2', 'Enterprise Server'), h('div.sv-sub', 'Put websites and games online on your network, keep programs running in the background, and run your own multiplayer server — all on this computer.'),
        h('div.sv-cards',
          card('globe', `${sites.length} website${sites.length === 1 ? '' : 's'} online`, 'Host anything you build in Code or export from Engine. Friends on your Wi-Fi can open it.', button({ label: 'Host a website', size: 'sm', onClick: () => { section = 'sites'; render(); renderNav(); } })),
          card('terminal', `${procs.filter((p) => p.running).length} program${procs.filter((p) => p.running).length === 1 ? '' : 's'} running`, 'Run servers, bots and scripts in any installed language, with live logs.', button({ label: 'Start a program', size: 'sm', onClick: () => newProgram() })),
          card('users', relay.running ? 'Multiplayer relay is on' : 'Multiplayer relay is off', 'Lets Enterprise Engine games and shared projects talk across computers on your network.', button({ label: relay.running ? 'Manage' : 'Start relay', size: 'sm', onClick: () => { section = 'multiplayer'; render(); renderNav(); } })),
          card('cpu', info ? `${info.cpus} CPU cores · ${fmtBytes(info.memory)}` : 'This computer', 'See installed languages and tools, network addresses and the local AI service.', button({ label: 'Details', size: 'sm', onClick: () => { section = 'computer'; render(); renderNav(); } }))));
      if (procs.length || sites.length) main.append(h('h3', 'Running now'), h('div.sv-list', ...sites.map(siteItem), ...procs.filter((p) => p.running).map(procItem)));
      return;
    }
    if (section === 'sites') {
      main.append(h('h2', 'Websites & games'), h('div.sv-sub', 'Each site gets its own address. Turn on “other devices” to let phones and computers on the same Wi-Fi open it.'),
        h('div.row.wrap', { style: 'margin-bottom:16px' }, button({ icon: 'code', label: 'Host my Code project', variant: 'primary', onClick: hostCodeProject }), button({ icon: 'folder-open', label: 'Host a folder…', onClick: hostFolder }), button({ icon: 'gamepad-2', label: 'Host a game from Engine', onClick: () => shell.open('engine') }), button({ icon: 'file-plus', label: 'Quick page', onClick: quickPage })),
        sites.length ? h('div.sv-list', ...sites.map(siteItem)) : emptyState({ icon: 'globe', title: 'No websites online', text: 'Host your Code project, a folder of files, or a game exported from Enterprise Engine.' }));
      return;
    }
    if (section === 'programs') {
      main.append(h('h2', 'Programs'), h('div.sv-sub', 'Start servers, bots and long-running scripts. They keep running while Enterprise is open, and stop when you quit.'),
        h('div.row', { style: 'margin-bottom:16px' }, button({ icon: 'plus', label: 'Start a program', variant: 'primary', onClick: () => newProgram() })),
        procs.length ? h('div.sv-list', ...procs.map(procItem)) : emptyState({ icon: 'terminal', title: 'Nothing running', text: 'Start one from a template or run any command, like “node server.js” or “python3 bot.py”.' }));
      if (selProc && procs.some((p) => p.id === selProc)) {
        const p = procs.find((x) => x.id === selProc); const input = textInput({ placeholder: 'Type input for the program and press Enter', onEnter: async (v) => { await api('/api/proc/input', { id: p.id, text: v + '\n' }); input.value = ''; } });
        main.append(h('h3', { style: 'margin-top:22px' }, `Logs — ${p.name}`), logsEl, h('div.row', { style: 'margin-top:8px' }, input, button({ icon: 'sparkles', label: 'Ask AI about these logs', size: 'sm', onClick: () => bus.emit('ai:panel-ask', `Here are the logs of my program "${p.name}" (command: ${p.cmd}). Explain what is happening and how to fix any errors:\n\n${logLines.slice(-80).map((l) => l.t).join('\n')}`) })));
        updateLogs();
      }
      return;
    }
    if (section === 'multiplayer') {
      main.append(h('h2', 'Multiplayer relay'), h('div.sv-sub', 'A relay passes game messages between players. Start it here, then on each other computer open Settings → Multiplayer and paste one of the addresses below. Exported Engine games can use it too (Game settings → Multiplayer server).'));
      const item = h('div.sv-item', h('div.sv-item-h', h('span', { class: 'sv-dot' + (relay.running ? ' on' : '') }), h('div.grow', h('b', relay.running ? `Running on port ${relay.port}` : 'Stopped')),
        relay.running ? button({ icon: 'square', label: 'Stop', size: 'sm', onClick: async () => { await api('/api/relay/stop', {}); refresh(); } }) : button({ icon: 'play', label: 'Start relay', variant: 'primary', size: 'sm', onClick: startRelay })));
      if (relay.running) { item.append(h('div.small.muted', 'Addresses for other computers on this network:'), ...(relay.urls || []).map(urlRow), h('div.row', button({ label: settings.get('net.relayUrl') ? 'This computer uses a relay ✓' : 'Use it on this computer too', size: 'sm', onClick: () => { settings.set('net.relayUrl', `ws://127.0.0.1:${relay.port}/ws`); toast('This computer now joins games through the relay', { kind: 'ok' }); render(); } }))); }
      main.append(item);
      if (relay.rooms?.length) main.append(h('h3', 'Active rooms'), h('table.sv-table', relay.rooms.map((r) => h('tr', h('td', r.name), h('td', `${r.players} player${r.players === 1 ? '' : 's'}`)))));
      main.append(h('h3', { style: 'margin-top:24px' }, 'Playing over the internet'), h('div.sv-sub', 'Run the same relay on any computer that the internet can reach (for example a small cloud server) with “npm run relay” from the Enterprise folder, open port 7700, and use ws://your-server:7700/ws as the address. The relay only forwards messages between players in the same room; it does not run code or store anything.'));
      return;
    }
    if (section === 'computer') {
      main.append(h('h2', 'This computer'));
      if (info) main.append(h('table.sv-table', [['Enterprise', info.version], ['System', `${info.os} (${info.arch})`], ['Processor', `${info.cpus} cores`], ['Memory', fmtBytes(info.memory)], ['Node.js', info.node], ['Network addresses', (info.lan || []).join(', ') || 'none found'], ['Local service port', String(info.port)]].map(([a, b]) => h('tr', h('td', a), h('td', b)))));
      if (tools) main.append(h('h3', { style: 'margin-top:22px' }, 'Languages Enterprise Code can run'), h('div.sv-sub', 'Install more from their official websites; Enterprise finds them automatically after a restart.'), h('table.sv-table', Object.values(tools).sort((a, b) => b.available - a.available || a.name.localeCompare(b.name)).map((t) => h('tr', h('td', t.name), h('td', t.available ? h('span', { style: 'color:#30c46c' }, '✓ installed') : h('span.dim', `not found (${t.tool})`))))));
      main.append(h('h3', { style: 'margin-top:22px' }, 'Local AI service'), h('div.sv-sub', llmText()),
        h('div.sv-sub', 'Other apps on this computer that speak the OpenAI API can use your local models at the address below while Enterprise is open. The address and key change every time Enterprise starts.'),
        urlRow(`http://127.0.0.1:${info?.port || '…'}/v1`), h('div.row', button({ label: 'Copy access key', size: 'sm', onClick: () => { navigator.clipboard?.writeText(platform.service.token); toast('Copied. Keep it private: it gives access to this computer’s Enterprise service.', { ms: 3500 }); } })));
    }
  }
  function llmText() {
    if (!llm) return 'Checking…';
    if (llm.available === false) return 'Local models are not available here: ' + llm.reason;
    const n = (llm.models || []).filter((m) => m.downloaded).length;
    return `Engine: llama.cpp on ${llm.gpu ? 'the GPU (' + llm.gpu + ')' : 'the CPU'} · ${n} model${n === 1 ? '' : 's'} downloaded${llm.loaded ? ' · loaded: ' + llm.loaded : ''}.`;
  }
  function siteItem(s) {
    return h('div.sv-item', h('div.sv-item-h', h('span.sv-dot.on'), h('div.grow', h('b', s.name || 'Website'), h('div.small.muted', `${s.files} file${s.files === 1 ? '' : 's'} · since ${fmtDate(s.started)}${s.lan ? ' · visible to other devices' : ' · this computer only'}`)), button({ icon: 'square', label: 'Stop', size: 'sm', onClick: async () => { await api('/api/host/stop', { id: s.id }); toast('Stopped ' + s.name); refresh(); } })),
      urlRow(s.url), ...(s.lanUrls || []).map(urlRow));
  }
  function procItem(p) {
    return h('div.sv-item', h('div.sv-item-h', h('span', { class: 'sv-dot' + (p.running ? ' on' : p.code ? ' err' : '') }), h('div.grow', h('b', p.name), h('div.small.muted', h('code', p.cmd), ` · ${p.running ? 'running since ' + fmtDate(p.started) : p.code == null || p.code === 0 ? 'stopped' : 'stopped with an error (code ' + p.code + ')'}`)),
      p.port ? button({ icon: 'external-link', label: `Open :${p.port}`, size: 'sm', onClick: () => platform.openExternal(`http://localhost:${p.port}`) }) : null,
      button({ icon: 'list', label: selProc === p.id ? 'Showing logs' : 'Logs', size: 'sm', variant: selProc === p.id ? 'subtle' : '', onClick: () => { selProc = p.id; logLines = []; logSince = 0; section = 'programs'; renderNav(); refresh(); } }),
      p.running ? button({ icon: 'square', label: 'Stop', size: 'sm', onClick: async () => { await api('/api/proc/stop', { id: p.id }); setTimeout(refresh, 400); } }) : iconBtn('trash-2', 'Remove', async () => { await api('/api/proc/remove', { id: p.id }); if (selProc === p.id) selProc = null; refresh(); }, { size: 'sm' })));
  }
  const logsEl = h('div.sv-logs');
  function updateLogs() {
    const atBottom = logsEl.scrollTop + logsEl.clientHeight >= logsEl.scrollHeight - 30;
    logsEl.innerHTML = logLines.slice(-1500).map((l) => `<span class="${l.s}">${escapeHtml(l.t)}</span>`).join('\n') || '<span class="sys">Waiting for output…</span>';
    if (atBottom) logsEl.scrollTop = logsEl.scrollHeight;
  }

  async function host(name, files, { lan } = {}) {
    if (lan == null) lan = await new Promise((res) => { let v = false; modal({ title: `Host “${name}”`, width: 440, body: h('div.stack', h('div.muted', 'Who should be able to open it?'), h('label.row', toggle({ value: false, onChange: (x) => (v = x) }), 'Also other devices on my Wi-Fi / network'), h('div.small.dim', 'Leave this off to keep it private to this computer.')), actions: [{ label: 'Cancel', onClick: () => res(null) }, { label: 'Put it online', primary: true, onClick: () => res(v) }], onClose: () => res(null) }); });
    if (lan == null) return null;
    try { const r = await api('/api/host/start', { name, files, lan }); toast(`“${name}” is online`, { kind: 'ok', action: { label: 'Open', onClick: () => platform.openExternal(r.url) } }); section = 'sites'; await refresh(); return r; }
    catch (e) { toast('Could not host: ' + e.message, { kind: 'error' }); return null; }
  }
  async function hostCodeProject() {
    const code = project.data('code'); const files = code?.files || {};
    if (!Object.keys(files).length) { toast('Your Code project is empty. Build a website in Enterprise Code first.', { kind: 'warn' }); return; }
    if (!files['index.html'] && !Object.keys(files).some((f) => f.endsWith('/index.html'))) toast('Tip: websites need an index.html file to show a home page.', { kind: 'warn', ms: 4000 });
    await host(project.current.name + ' (Code)', files);
  }
  async function hostFolder() {
    const dir = await platform.pickFolder?.(); if (!dir) return;
    const busy = toast('Reading the folder…', { ms: 0 });
    try {
      const res = await api('/api/fs/readdir', { dir }); const files = {}; const sep = dir.includes('\\') ? '\\' : '/';
      // Text files arrive directly; images and other binary files are read one by one (up to 5 MB each).
      for (const [rel, content] of Object.entries(res.files || {})) {
        if (content != null) { files[rel] = content; continue; }
        try { const r = await api('/api/fs/readfile', { path: dir.replace(/[\\/]+$/, '') + sep + rel.split('/').join(sep) }); files[rel] = r.content; } catch { /* too large: skipped */ }
      }
      busy();
      await host(dir.split(/[\\/]/).filter(Boolean).pop() || 'Folder', files);
    } catch (e) { busy(); toast('Could not read the folder: ' + e.message, { kind: 'error' }); }
  }
  async function quickPage() {
    let title = 'Hello!', text = 'This page is hosted from my computer with Enterprise Server.';
    const ok = await new Promise((res) => modal({ title: 'Quick page', width: 480, body: h('div.stack', field('Title', textInput({ value: title, onInput: (v) => (title = v) }), { inline: false }), field('Text', textArea({ value: text, onInput: (v) => (text = v), rows: 4 }), { inline: false })), actions: [{ label: 'Cancel', onClick: () => res(false) }, { label: 'Continue', primary: true, onClick: () => res(true) }], onClose: () => res(false) }));
    if (!ok) return;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:680px;margin:60px auto;padding:0 20px;line-height:1.6;color:#1d1f23}h1{font-size:40px}</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text).replace(/\n/g, '<br>')}</p></body></html>`;
    await host(title, { 'index.html': html });
  }
  async function newProgram(preset) {
    const win = platform.os === 'win32'; let name = preset?.name || 'My program', cmd = preset ? (win && preset.winCmd) || preset.cmd : '', folder = '';
    const run = async (n, c, files, cwd) => { try { const r = await api('/api/proc/start', { name: n, cmd: c, files, cwd: cwd || undefined }); selProc = r.id; logLines = []; logSince = 0; section = 'programs'; toast(`Started “${n}”`, { kind: 'ok' }); refresh(); return r; } catch (e) { toast('Could not start: ' + e.message, { kind: 'error' }); } };
    const folderLabel = h('span.small.muted', 'A private temporary folder');
    const cmdIn = textInput({ value: cmd, placeholder: 'node server.js', onInput: (v) => (cmd = v) });
    const m = modal({ title: 'Start a program', width: 600, body: h('div.stack',
      h('div.small.muted', 'Start from an example:'), h('div.sv-tpl', PROGRAM_TEMPLATES.map((t) => h('button', { type: 'button', onclick: () => { m.close(); run(t.name, (win && t.winCmd) || t.cmd, t.files); } }, h('b', t.name), h('small', t.desc)))),
      h('div.small.muted', { style: 'margin-top:6px' }, 'Or run any command:'), field('Name', textInput({ value: name, onInput: (v) => (name = v) })), field('Command', cmdIn),
      h('div.row', button({ icon: 'folder-open', label: 'Run inside a folder…', size: 'sm', onClick: async () => { const d = await platform.pickFolder?.(); if (d) { folder = d; folderLabel.textContent = d; } } }), folderLabel)),
      actions: [{ label: 'Cancel' }, { label: 'Start', primary: true, onClick: () => { if (!cmd.trim()) { toast('Type a command first'); return false; } run(name.trim() || cmd, cmd.trim(), {}, folder); } }] });
  }
  async function startRelay() { try { relay = await api('/api/relay/start', { port: 7777 }); toast('Relay started', { kind: 'ok' }); refresh(); } catch (e) { toast('Could not start the relay: ' + e.message + '. Is port 7777 in use?', { kind: 'error' }); } }

  renderNav(); render();
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.command || a.name || '' });
  return {
    el,
    onShow: () => { visible = true; refresh(true); clearInterval(timer); timer = setInterval(() => visible && refresh(), 1500); },
    onHide: () => { visible = false; clearInterval(timer); },
    receive: async (p) => { if (p.kind === 'host' && p.files) await host(p.name || 'Website', p.files); },
    sendTargets: () => [],
    menus: () => [{ label: 'Server', items: [{ label: 'Host my Code project', icon: 'code', onClick: hostCodeProject }, { label: 'Host a folder…', icon: 'folder-open', onClick: hostFolder }, { label: 'Start a program…', icon: 'terminal', onClick: () => newProgram() }, '-', { label: relay.running ? 'Stop multiplayer relay' : 'Start multiplayer relay', icon: 'users', onClick: async () => { if (relay.running) { await api('/api/relay/stop', {}); refresh(); } else startRelay(); } }] }],
    commands: [
      { id: 'server.host-code', title: 'Host my Code project as a website', icon: 'globe', run: hostCodeProject },
      { id: 'server.program', title: 'Start a program or server', icon: 'terminal', run: () => newProgram() },
      { id: 'server.relay', title: 'Start the multiplayer relay', icon: 'users', run: startRelay },
    ],
    aiPlaceholder: 'Ask about servers, hosting or logs…',
    aiSuggestions: ['Start a Node.js web server for me', 'Why did my program stop?', 'How do my friends join my game?'],
    aiGuide: 'You help run servers on the user’s own computer. Before starting a program, say what it does. Prefer the example programs for beginners. Never run destructive commands.',
    getContext: () => `Hosted sites: ${sites.map((s) => `${s.name} (${s.url})`).join(', ') || 'none'}. Programs: ${procs.map((p) => `${p.name} [${p.running ? 'running' : 'exited ' + p.code}] \`${p.cmd}\``).join(', ') || 'none'}. Relay: ${relay.running ? 'on, port ' + relay.port : 'off'}.${selProc ? `\nRecent logs of the selected program:\n${logLines.slice(-40).map((l) => l.t).join('\n')}` : ''}`,
    aiTools: () => platform.service ? [
      T('list_running', 'Look at what is running', 'List hosted websites, programs and the relay.', {}, async () => ({ sites, programs: procs, relay }), [], false),
      T('start_program', 'Start a program', 'Run a long-running command (a server, bot or script). Optional files to create first (filename -> content).', { name: { type: 'string' }, command: { type: 'string' }, files: { type: 'object' } }, async ({ name, command, files }) => { const r = await api('/api/proc/start', { name: name || command, cmd: command, files: files || {} }); selProc = r.id; logLines = []; logSince = 0; section = 'programs'; refresh(); await new Promise((res) => setTimeout(res, 1500)); const lg = await api(`/api/proc/logs?id=${r.id}&since=0`); return { id: r.id, running: lg.running, firstOutput: lg.lines.slice(0, 30).map((l) => l.t) }; }, ['command']),
      T('stop_program', 'Stop a program', 'Stop a running program by name.', { name: { type: 'string' } }, async ({ name }) => { const p = procs.find((x) => x.name === name || x.id === name); if (!p) return { error: 'No program named ' + name }; await api('/api/proc/stop', { id: p.id }); refresh(); return { ok: true }; }, ['name']),
      T('read_logs', 'Read program logs', 'Read the latest output of a program.', { name: { type: 'string' } }, async ({ name }) => { const p = procs.find((x) => x.name === name || x.id === name); if (!p) return { error: 'No program named ' + name }; const lg = await api(`/api/proc/logs?id=${p.id}&since=0`); return { running: lg.running, lines: lg.lines.slice(-100).map((l) => l.t) }; }, ['name'], false),
      T('start_relay', 'Start the multiplayer relay', 'Start the LAN multiplayer relay on port 7777.', {}, async () => { await startRelay(); return relay; }),
    ] : [],
  };
}
