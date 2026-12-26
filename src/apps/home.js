// Enterprise Home: start here.
import { h, clear, fmtDate, injectCSS, fmtBytes } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, toast } from '../core/ui.js';
import { APPS } from './registry.js';
import { ai } from '../ai/ai.js';
import { updates } from '../core/updates.js';
import { updateSlot } from '../core/update-ui.js';
import { commands } from '../core/commands.js';

const CSS = `
.home { overflow-y: auto; height: 100%; }
.home-inner { max-width: 1180px; margin: 0 auto; padding: 34px 28px 48px; display: flex; flex-direction: column; gap: 30px; }
.home-hero { display: flex; flex-direction: column; gap: 14px; }
.home-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.home-hello { font-size: 30px; font-weight: 700; letter-spacing: -.02em; line-height: 1.1; margin: 0; }
.home-sub { color: var(--text-2); font-size: 14px; margin: 0; }
.home-ask { display: flex; align-items: center; gap: 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 16px; padding: 8px 8px 8px 16px; max-width: 760px; box-shadow: var(--shadow-sm); }
.home-ask:focus-within { border-color: #8b7bff; box-shadow: 0 0 0 4px rgba(139, 123, 255, .15); }
.home-ask .ico { color: #a497ff; }
.home-ask input { flex: 1; border: 0; outline: none; background: transparent; font-size: 15px; height: 36px; }
.home-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.home-section-title { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 650; color: var(--text-2); margin-bottom: 12px; }
.app-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
.app-card { position: relative; display: flex; gap: 14px; align-items: flex-start; text-align: left; padding: 16px; border-radius: 14px; border: 1px solid var(--line); background: var(--bg-1); color: var(--text); transition: border-color .12s, transform .12s, background .12s; overflow: hidden; }
.app-card:hover { border-color: color-mix(in srgb, var(--c) 60%, transparent); background: var(--bg-2); transform: translateY(-1px); }
.app-card-icon { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; flex: none; color: var(--c); background: color-mix(in srgb, var(--c) 16%, transparent); }
.app-card-name { font-weight: 650; font-size: 14px; }
.app-card-desc { color: var(--text-2); font-size: 12.5px; margin-top: 3px; line-height: 1.45; }
.app-card-group { position: absolute; top: 12px; right: 14px; font-size: 10.5px; color: var(--text-3); }
.home-row { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 20px; }
.home-panel { border: 1px solid var(--line); background: var(--bg-1); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.recent { display: flex; flex-direction: column; gap: 2px; }
.recent-item { display: flex; align-items: center; gap: 12px; padding: 8px; border-radius: 10px; cursor: pointer; }
.recent-item:hover { background: var(--bg-3); }
.recent-thumb { width: 52px; height: 36px; border-radius: 6px; background: var(--bg-4); display: grid; place-items: center; color: var(--text-3); overflow: hidden; flex: none; }
.recent-thumb img { width: 100%; height: 100%; object-fit: cover; }
.recent-apps { display: flex; gap: 4px; color: var(--text-3); }
.media-strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.media-tile { aspect-ratio: 4/3; border-radius: 8px; background: var(--bg-3); overflow: hidden; display: grid; place-items: center; color: var(--text-3); position: relative; cursor: pointer; border: 1px solid var(--line); }
.media-tile img, .media-tile video { width: 100%; height: 100%; object-fit: cover; }
.media-tile span { position: absolute; left: 4px; right: 4px; bottom: 3px; font-size: 10px; color: #fff; text-shadow: 0 1px 2px #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ai-card { display: flex; align-items: center; gap: 12px; }
.ai-card-icon { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: rgba(139, 123, 255, .15); color: #a497ff; flex: none; }
@media (max-width: 900px) { .home-row { grid-template-columns: 1fr; } }
`;

const QUICK = [
  { label: 'Edit a video', icon: 'clapperboard', app: 'video' },
  { label: 'Remove a background', icon: 'image', app: 'photo', payload: { kind: 'tool', tool: 'remove-bg' } },
  { label: 'Design a post or poster', icon: 'pen-tool', app: 'design', payload: { kind: 'new' } },
  { label: 'Build a website', icon: 'code', app: 'code', payload: { kind: 'template', template: 'website' } },
  { label: 'Make a game', icon: 'gamepad-2', app: 'engine' },
  { label: 'Write a document', icon: 'feather', app: 'writings' },
  { label: 'Make slides', icon: 'presentation', app: 'presents' },
  { label: 'Make a quiz or a course', icon: 'graduation-cap', app: 'learn', payload: { kind: 'new' } },
  { label: 'Fill in & sign a PDF', icon: 'file-text', app: 'pdf', payload: { kind: 'new' } },
  { label: 'Plan a project', icon: 'kanban', app: 'plan', payload: { kind: 'new' } },
  { label: 'Draw a flowchart', icon: 'workflow', app: 'diagrams', payload: { kind: 'new' } },
  { label: 'Make a dashboard from data', icon: 'chart-column', app: 'data', payload: { kind: 'new' } },
  { label: 'Plan a room or a home', icon: 'floor-plan', app: 'floorplan', payload: { kind: 'new' } },
  { label: 'Make a song', icon: 'piano', app: 'audio', payload: { kind: 'starter' } },
];

export default async function create(ctx) {
  injectCSS('home', CSS);
  const { shell, project, bus } = ctx;
  const el = h('div.home');
  // The update icon lives on Home only. It is made once and moved into each fresh render.
  const upd = updates.supported ? updateSlot({ onExport: () => commands.run('project.export') }) : null;
  const askInput = h('input', { placeholder: 'Ask anything, or describe what you want to make…', spellcheck: false, onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' && askInput.value.trim()) { shell.send('ai', { kind: 'ask', text: askInput.value.trim() }); askInput.value = ''; } } });

  const render = async () => {
    const hour = new Date().getHours();
    const hello = hour < 5 ? 'Working late?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const projects = await project.list();
    const assets = project.assets.list().slice(-12).reverse();
    const status = ai.status();
    clear(el).append(h('div.home-inner',
      h('div.home-hero',
        h('div.home-top', h('h1.home-hello', hello + (hello.endsWith('?') ? ' ' : '. ') + 'What will you make today?'), upd),
        h('p.home-sub', 'Every app shares your project, so you can move between them and everything comes with you.'),
        h('div.home-ask', icon('sparkles', 18), askInput, button({ label: 'Ask', variant: 'primary', onClick: () => askInput.value.trim() && shell.send('ai', { kind: 'ask', text: askInput.value.trim() }) })),
        h('div.home-chips', QUICK.map((q) => h('button.chip', { type: 'button', onclick: () => shell.send(q.app, q.payload) }, icon(q.icon, 14), q.label)))),
      h('div', h('div.home-section-title', h('span', 'Apps')), h('div.app-grid', APPS.filter((a) => a.id !== 'home').map((a) =>
        h('button.app-card', { type: 'button', style: { '--c': a.color }, onclick: () => shell.open(a.id) },
          h('div.app-card-icon', icon(a.icon, 22)), h('div', h('div.app-card-name', a.name), h('div.app-card-desc', a.desc)))))),
      h('div.home-row',
        h('div.home-panel',
          h('div.home-section-title', h('span', 'Recent projects'), button({ label: 'All projects', size: 'sm', variant: 'ghost', onClick: () => shell.openProjects() })),
          h('div.recent', projects.slice(0, 6).map((p) => h('div.recent-item', { onclick: async () => { if (p.id !== project.current.id) { await project.open(p.id); toast('Opened “' + p.name + '”'); } } },
            h('div.recent-thumb', p.thumb ? h('img', { src: p.thumb, alt: '' }) : icon('folder', 18)),
            h('div.grow', h('div', { style: 'font-weight:600' }, p.name, p.id === project.current.id ? h('span.badge.accent', { style: 'margin-left:8px' }, 'Open') : null), h('div.small.muted', fmtDate(p.modified) + ' · ' + p.assets + ' media')),
            h('div.recent-apps', p.apps.slice(0, 5).map((id) => { const a = APPS.find((x) => x.id === id); return a ? icon(a.icon, 13) : null; })))))),
        h('div.stack',
          h('div.home-panel', h('div.ai-card', h('div.ai-card-icon', icon(status.local ? 'cpu' : 'sparkles', 20)), h('div.grow', h('div', { style: 'font-weight:600' }, status.ready ? 'AI is ready' : 'Set up your AI'), h('div.small.muted', status.ready ? status.label : 'Download a free model that runs on this computer, or add a key.')), button({ label: status.ready ? 'Manage' : 'Set up', size: 'sm', variant: status.ready ? '' : 'primary', onClick: () => shell.openSettings('ai') }))),
          h('div.home-panel',
            h('div.home-section-title', h('span', 'Media in this project'), button({ label: 'Import', icon: 'upload', size: 'sm', variant: 'ghost', onClick: async () => { const files = await ctx.platform.openFiles({ multiple: true, accept: 'image/*,video/*,audio/*,.glb,.gltf,.obj,.stl' }); for (const f of files) await project.assets.add(f); if (files.length) toast(`Imported ${files.length} file${files.length > 1 ? 's' : ''}`, { kind: 'ok' }); } })),
            assets.length ? h('div.media-strip', assets.map((a) => mediaTile(a))) : h('div.small.muted', 'Drag photos, videos or audio anywhere into Enterprise to add them.'))))));
  };

  function mediaTile(a) {
    const tile = h('div.media-tile', { dataset: { tip: a.name }, onclick: () => shell.send({ image: 'photo', video: 'video', audio: 'audio', model: '3d', pdf: 'pdf' }[a.type] || 'photo', { kind: 'asset', assetId: a.id }) }, icon({ image: 'image', video: 'film', audio: 'music', model: 'box', pdf: 'file-text' }[a.type] || 'file', 20), h('span', a.name));
    if (a.type === 'image') project.assets.url(a.id).then((u) => u && tile.prepend(h('img', { src: u, alt: '' })));
    return tile;
  }

  bus.on('project:open', render); bus.on('assets:changed', () => shell.current === 'home' && render()); bus.on('ai:status', () => shell.current === 'home' && render());
  await render();
  return { el, onShow: render, aiSuggestions: ['What can Enterprise do?', 'Help me plan a short film', 'Which app should I use to make a logo?'] };
}
