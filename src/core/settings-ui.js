// Settings window.
import { h, clear, fmtBytes, kbd } from './dom.js';
import { icon } from './icons.js';
import { modal, segmented, toggle, field, textInput, button, toast, confirmDialog, select } from './ui.js';
import { settings } from './settings.js';
import { platform } from './platform.js';
import { storageEstimate, persistent } from './store.js';
import { commands } from './commands.js';
import { learn, QUESTIONS } from './learn.js';
import { updates } from './updates.js';
import { bus } from './bus.js';

const TABS = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'ai', label: 'AI models & keys', icon: 'sparkles' },
  { id: 'multiplayer', label: 'Multiplayer', icon: 'users' },
  { id: 'storage', label: 'Storage', icon: 'hard-drive' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'keyboard' },
  { id: 'about', label: 'About', icon: 'info' },
];

export function openSettings(tab = 'general') {
  const nav = h('nav.settings-nav');
  const body = h('div.settings-body');
  const show = async (id) => {
    for (const b of nav.children) b.classList.toggle('on', b.dataset.id === id);
    clear(body);
    if (id === 'ai') { const { renderAISettings } = await import('../ai/settings-ui.js'); renderAISettings(body); }
    else body.append(...PAGES[id]().filter(Boolean));
  };
  for (const t of TABS) nav.append(h('button.settings-tab', { type: 'button', dataset: { id: t.id }, onclick: () => show(t.id) }, icon(t.icon, 16), h('span', t.label)));
  modal({ title: 'Settings', icon: 'settings', width: 920, cls: 'settings-modal', body: h('div.settings', nav, body) });
  show(tab);
}

/** Quick questions (learn.js): turn them off, see and change every answer, or forget them all. */
function learnSettings() {
  const list = h('div.learn-answers');
  const paint = () => {
    clear(list);
    for (const q of QUESTIONS) {
      const sel = select({ options: [{ value: '', label: 'Not set' }, ...q.options], value: learn.pref(q.id, ''), onChange: (v) => learn.set(q.id, v || null) }); sel.style.width = '230px';
      list.append(field(q.label, sel));
    }
  };
  paint();
  return [
    field('Ask me quick questions', toggle({ value: learn.enabled(), onChange: (v) => learn.setEnabled(v) })),
    h('p.muted.small', 'Now and then, right after you use an AI tool, AI may ask one short, optional question about how you like it to help, like softer or sharper selection edges. You can ignore it. Your answers only change how AI helps from then on; they never edit your work.'),
    h('div.small', { style: 'margin-top:4px;font-weight:600' }, 'What you told AI so far'),
    list,
    h('div.row', button({ label: 'Forget my answers', icon: 'rotate-ccw', size: 'sm', onClick: async () => {
      if (!(await confirmDialog({ title: 'Forget your answers?', message: 'AI goes back to its usual way of helping, and may ask its quick questions again.', okLabel: 'Forget' }))) return;
      learn.forgetAll(); paint(); toast('Your answers are forgotten.', { kind: 'ok' });
    } })),
  ];
}

const PAGES = {
  general: () => [
    h('h3', 'Appearance'),
    field('Theme', segmented({ options: [{ value: 'system', label: 'System' }, { value: 'dark', label: 'Dark', icon: 'moon' }, { value: 'light', label: 'Light', icon: 'sun' }], value: settings.get('theme'), onChange: (v) => settings.set('theme', v) })),
    field('Interface size', select({ options: [{ value: '0.9', label: 'Compact (90%)' }, { value: '1', label: 'Default' }, { value: '1.1', label: 'Large (110%)' }, { value: '1.25', label: 'Extra large (125%)' }], value: String(settings.get('uiScale')), onChange: (v) => settings.set('uiScale', +v) })),
    field('Reduce motion', toggle({ value: settings.get('reduceMotion'), onChange: (v) => { settings.set('reduceMotion', v); document.documentElement.classList.toggle('reduce-motion', v); } })),
    h('h3', 'How AI helps'),
    h('p.muted', 'Enterprise AI is designed to help, not take over. Choose how AI suggestions are applied.'),
    field('AI changes', segmented({ options: [{ value: 'suggest', label: 'Suggest, I approve' }, { value: 'apply', label: 'Apply directly (undoable)' }], value: settings.get('ai.helpStyle'), onChange: (v) => settings.set('ai.helpStyle', v) })),
    ...learnSettings(),
    h('h3', 'Projects'),
    field('Autosave', toggle({ value: settings.get('autosave'), onChange: (v) => settings.set('autosave', v) }), { hint: `Your work is saved to ${platform.service ? 'this computer' : 'this device'} as you go.` }),
  ],
  multiplayer: () => {
    const url = textInput({ value: settings.get('net.relayUrl') || '', placeholder: 'ws://my-server.example.com:7700/ws', onChange: (v) => settings.set('net.relayUrl', v.trim()) });
    return [
      h('h3', 'How multiplayer works'),
      h('p.muted', platform.service
        ? 'Games made in Enterprise Engine and live collaboration connect through a relay. On this computer and your local network, Enterprise uses its built-in service automatically. To play over the internet, run the relay on any server and paste its address here.'
        // The web and Android apps have no built-in service, and a secure page may only open secure (wss://) connections.
        : 'Games made in Enterprise Engine and live collaboration connect through a relay. Without one they connect between windows on this device. To play with other devices, run the relay on a server and paste its address here: from the web and Android apps it must be a secure wss:// address.'),
      field('Internet relay address', url, { inline: false, hint: `Leave empty to use ${platform.service ? 'this computer' : 'this device'}. Run a relay with: node server/enterprise-server.js --relay --port 7700` }),
      h('div.row', button({ label: 'Test connection', icon: 'plug', onClick: async () => {
        try { const hub = await platform.net.join('connection-test', { name: 'Tester' }); toast('Connected using ' + hub.kind, { kind: 'ok' }); hub.leave(); } catch (e) { toast('Could not connect: ' + e.message, { kind: 'error' }); }
      } })),
    ];
  },
  storage: () => {
    const info = h('div.stack', h('div.muted', 'Checking…'));
    storageEstimate().then((e) => {
      clear(info).append(
        h('div.info-row', h('span.muted', 'Used by Enterprise'), h('span', e ? fmtBytes(e.usage) : 'Unknown')),
        h('div.info-row', h('span.muted', 'Available'), h('span', e ? fmtBytes(e.quota - e.usage) : 'Unknown')),
        h('div.info-row', h('span.muted', 'Saved to disk'), h('span', persistent ? 'Yes' : 'No (temporary session)')));
    });
    return [
      h('h3', 'Storage'), info,
      h('p.muted', platform.service
        ? 'Projects and media are stored in Enterprise’s data folder on this computer. Use Export project file to save a portable .enterprise file you can back up or move to another computer.'
        : `Projects and media are stored ${platform.native ? 'in the app' : 'in this browser'} on this device${platform.native ? '' : ', and removing the browser’s data for this site removes them'}. Use Export project file (in the project menu) to save a portable .enterprise file you can back up or open on another device.`),
      h('h3', 'Reset'),
      h('div.row', button({ label: 'Reset settings', icon: 'rotate-ccw', onClick: async () => { if (await confirmDialog({ title: 'Reset all settings?', message: 'Theme, AI keys and preferences will be cleared. Projects are kept.', okLabel: 'Reset', danger: true })) { settings.reset(); toast('Settings reset'); } } })),
    ];
  },
  shortcuts: () => {
    const rows = commands.available().filter((c) => c.shortcut).sort((a, b) => (a.category || '').localeCompare(b.category || ''));
    return [h('h3', 'Keyboard shortcuts'), h('p.muted', 'Press ' + kbd('Ctrl+K') + ' anywhere to search every command.'),
      h('div.shortcut-list', rows.map((c) => h('div.info-row', h('span', c.title, h('span.dim', '  ' + (c.category || ''))), h('kbd', kbd(Array.isArray(c.shortcut) ? c.shortcut[0] : c.shortcut)))))];
  },
  about: () => {
    const svc = platform.service?.info;
    return [
      h('div.about-hero', icon('enterprise', 40), h('div', h('div.about-name', 'Enterprise'), h('div.muted', 'Version ' + platform.version))),
      h('p', platform.describe()),
      updates.supported ? updatesSection() : null,
      svc ? h('div.stack', h('div.info-row', h('span.muted', 'Local service'), h('span', 'Running on port ' + svc.port)), h('div.info-row', h('span.muted', 'System'), h('span', `${svc.os} ${svc.arch} · ${svc.cpus} cores · ${fmtBytes(svc.memory)} RAM`))) : null,
      h('h3', 'Open source components'),
      h('p.muted', 'three.js (MIT), CodeMirror (MIT), Anthropic TypeScript SDK (MIT), node-llama-cpp (MIT), Lucide icons (ISC), Inter and JetBrains Mono fonts (OFL). Local AI models are made by their respective authors and carry their own licenses, shown when you download them.'),
    ];
  },
};

/* Settings → About → Updates. The update itself happens from the icon on Home. */
function updatesSection() {
  const status = h('div.small.muted');
  const paint = () => {
    const st = updates.state, u = st.update;
    clear(status);
    if (st.status === 'checking') status.append('Checking GitHub for a newer version…');
    else if (u && ['available', 'ready', 'downloading', 'installing'].includes(st.status)) {
      status.append(`Enterprise ${u.version} is available. `, button({ label: 'Show on Home', size: 'sm', variant: 'ghost', onClick: async () => {
        status.closest('.settings-modal')?.querySelector('.modal-head button[aria-label="Close"]')?.click();
        const { shell } = await import('./shell.js'); await shell.open('home'); setTimeout(() => bus.emit('updates:open'), 150);
      } }));
    } else if (st.status === 'none') status.append(`You have the latest version${st.latest ? ' (' + st.latest + ')' : ''}.`);
    else if (st.status === 'error') status.append(st.error || 'The update check did not work.');
    else status.append(updates.auto() ? 'Enterprise checks GitHub for updates when it starts and every few hours.' : 'Automatic checks are off.');
  };
  const off = bus.on('updates:changed', () => { if (!status.isConnected) { off?.(); return; } paint(); });
  paint();
  return h('div.stack',
    h('h3', 'Updates'),
    field('Check for updates automatically', toggle({ value: updates.auto(), onChange: (v) => { updates.setAuto(v); paint(); } }), { hint: 'Only the version list on github.com/HorseyHerd/Enterprise is read; nothing about you or this device is sent. An icon on Home offers the update.' }),
    h('div.row', button({ label: 'Check now', icon: 'refresh-cw', size: 'sm', cls: 'upd-check-now', onClick: () => updates.check({ manual: true }) }), status));
}
