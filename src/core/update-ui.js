// The update icon on the Home page (and nowhere else). It appears when a newer Enterprise is available; one click opens a
// small panel with what's new and "Update and restart", which downloads, verifies, installs and reopens Enterprise.
import { h, clear, injectCSS, fmtBytes } from './dom.js';
import { icon } from './icons.js';
import { button, popover, spinner } from './ui.js';
import { bus } from './bus.js';
import { updates } from './updates.js';

const CSS = `
/* Its own colour (Home's purple), so the icon stands out on Home's neutral accent. */
.upd-slot, .upd-popover { --accent: #7c6cf2; --accent-rgb: 124, 108, 242; }
.upd-slot { flex: none; display: flex; align-items: center; min-height: 36px; }
.upd-v { white-space: nowrap; }
.upd-btn { position: relative; width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--accent); display: grid; place-items: center; cursor: pointer; padding: 0; transition: transform .12s ease, box-shadow .12s ease; }
.upd-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 14px rgba(var(--accent-rgb), .25); }
.upd-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.upd-dot { position: absolute; top: 1px; right: 1px; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); border: 2px solid var(--bg-1); }
.upd-ring { position: absolute; inset: -3px; width: 42px; height: 42px; transform: rotate(-90deg); pointer-events: none; }
.upd-ring circle { fill: none; stroke-width: 3; }
.upd-ring .bg { stroke: var(--line-2); }
.upd-ring .fg { stroke: var(--accent); stroke-linecap: round; transition: stroke-dashoffset .25s linear; }
.upd-btn.error { color: #e5484d; }
.upd-pop { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.upd-head { display: flex; gap: 12px; align-items: flex-start; }
.upd-head .ico-wrap { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .14); color: var(--accent); flex: none; }
.upd-title { font-weight: 650; font-size: 14px; line-height: 1.3; }
.upd-notes { max-height: 170px; overflow-y: auto; font-size: 12.5px; line-height: 1.45; color: var(--text-2); background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; white-space: pre-wrap; }
.upd-bar { height: 6px; border-radius: 3px; background: var(--line-2); overflow: hidden; }
.upd-bar > i { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 3px; transition: width .25s linear; }
.upd-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.upd-link { background: none; border: 0; padding: 0; color: var(--text-2); font-size: 12px; text-decoration: underline; cursor: pointer; }
.upd-err { color: #e5484d; font-size: 12.5px; }
.upd-steps { margin: 0; padding-left: 18px; font-size: 12.5px; line-height: 1.5; }
`;

const KIND_NOTE = {
  nsis: 'Enterprise saves your work, closes, installs the update and opens again.',
  portable: 'Enterprise saves your work, replaces this program file with the new version and opens again.',
  mac: 'Enterprise saves your work, closes, replaces itself with the new version and opens again.',
  appimage: 'Enterprise saves your work, replaces its AppImage file and opens again.',
  deb: 'Enterprise saves your work and installs the update. Your computer asks for your password.',
};

/** Release notes as short plain text: no Markdown marks, and only the part about this version. */
export function notesText(md, max = 1400) {
  let t = String(md || '').split(/\n#{1,3}\s*(Downloads?|Which file|Installing|How to install)\b/i)[0];
  t = t.replace(/\r/g, '').replace(/^#{1,6}\s*/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + ' …' : t;
}

function ring(p) {
  const r = 19, c = 2 * Math.PI * r;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'upd-ring'); svg.setAttribute('viewBox', '0 0 42 42');
  for (const [cls, off] of [['bg', 0], ['fg', c * (1 - Math.max(0, Math.min(1, p)))]]) {
    const ci = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ci.setAttribute('class', cls); ci.setAttribute('cx', '21'); ci.setAttribute('cy', '21'); ci.setAttribute('r', String(r));
    ci.setAttribute('stroke-dasharray', String(c)); ci.setAttribute('stroke-dashoffset', String(off));
    svg.appendChild(ci);
  }
  return svg;
}

/** The Home page's update icon. Create it once per Home page and put it in the header on every render. */
export function updateSlot({ onExport } = {}) {
  injectCSS('updates', CSS);
  const slot = h('div.upd-slot');
  let pop = null, body = null;

  const pct = () => { const s = updates.state; return s.total ? s.received / s.total : 0; };
  function label() {
    const s = updates.state, u = s.update;
    if (s.status === 'downloading') return `Downloading Enterprise ${u.version}: ${Math.round(pct() * 100)}%`;
    if (s.status === 'installing' || s.status === 'ready') return `Installing Enterprise ${u.version}`;
    return `Update available: Enterprise ${u.version}`;
  }
  function paint() {
    clear(slot);
    if (!updates.showIcon()) { pop?.close(); return; }
    const s = updates.state;
    const busy = s.status === 'downloading' || s.status === 'installing' || s.status === 'ready';
    const btn = h('button.upd-btn' + (s.status === 'error' ? '.error' : ''), { type: 'button', 'aria-label': label(), dataset: { tip: label() }, onclick: () => open(btn) },
      icon(s.status === 'error' ? 'circle-alert' : 'download', 18));
    btn.append(busy ? ring(s.status === 'downloading' ? pct() : 1) : h('span.upd-dot'));
    slot.append(btn);
  }

  function panel() {
    const s = updates.state, u = s.update;
    if (!u) return h('div.upd-pop', h('div.muted', 'Enterprise is up to date.'));
    const android = s.kind === 'android';
    const head = (title, sub) => h('div.upd-head', h('div.ico-wrap', icon('download', 18)), h('div.grow', h('div.upd-title', ...[].concat(title)), sub ? h('div.small.muted', sub) : null));
    const ver = h('span.upd-v', 'Enterprise ' + u.version);
    const sub = `You have ${s.current}${u.prerelease ? ' · developer build' : ''}${u.size ? ' · ' + fmtBytes(u.size) : ''}`;
    const notes = notesText(u.notes);
    const notesBox = notes ? h('div.upd-notes', notes) : null;
    const pageBtn = button({ label: 'Release notes', icon: 'external-link', size: 'sm', variant: 'ghost', onClick: () => updates.openPage() });

    if (s.status === 'downloading') {
      const p = pct();
      return h('div.upd-pop', head(['Downloading ', h('span.upd-v', u.version + '…')], `${Math.round(p * 100)}% · ${fmtBytes(s.received)} of ${fmtBytes(s.total)}`),
        h('div.upd-bar', h('i', { style: { width: (p * 100).toFixed(1) + '%' } })),
        h('div.small.muted', 'You can keep working. The file is checked against GitHub’s checksum before anything is installed.'),
        h('div.upd-actions', button({ label: 'Cancel', size: 'sm', onClick: () => updates.cancel() })));
    }
    if (s.status === 'installing' || (s.status === 'ready' && !s.error && !s.note)) {
      return h('div.upd-pop', head(['Installing ', h('span.upd-v', u.version + '…')], null),
        h('div.row', spinner(16), h('div.small', s.note || 'Your work is saved first. Enterprise closes and opens again by itself.')));
    }
    const out = h('div.upd-pop', head([ver, ' is available'], sub));
    if (notesBox) out.append(notesBox);
    if (s.error) out.append(h('div.upd-err', s.error));
    if (s.note) out.append(h('div.small', s.note));
    if (android) {
      if (u.reinstall) {
        out.append(h('div.small', 'This build of the Android app cannot be updated in place (it was signed with a key made for it alone). To move to the new version:'),
          h('ol.upd-steps', h('li', 'Export your work (button below).'), h('li', 'Download the new version.'), h('li', 'Uninstall Enterprise, then open the download to install it, and import your work.')));
        out.append(h('div.upd-actions',
          button({ label: 'Export my work', icon: 'upload', size: 'sm', onClick: () => onExport?.() }),
          button({ label: 'Download', icon: 'download', size: 'sm', variant: 'primary', onClick: () => updates.update() }), pageBtn));
      } else {
        out.append(h('div.small.muted', 'Your browser downloads the new version. Open it to install: Android asks you to confirm.'),
          h('div.upd-actions', button({ label: 'Download the update', icon: 'download', size: 'sm', variant: 'primary', onClick: () => updates.update() }), pageBtn));
      }
    } else if (u.canInstall) {
      out.append(h('div.small.muted', KIND_NOTE[s.kind] || 'Enterprise saves your work, installs the update and opens again.'),
        h('div.upd-actions', button({ label: s.error && s.status === 'ready' ? 'Try installing again' : s.error ? 'Try again' : 'Update and restart', icon: 'download', size: 'sm', variant: 'primary', cls: 'upd-go', onClick: () => updates.update() }), pageBtn));
    } else {
      out.append(h('div.small.muted', 'This copy of Enterprise cannot update itself. Download the new version from the release page.'),
        h('div.upd-actions', button({ label: 'Open the download page', icon: 'external-link', size: 'sm', variant: 'primary', onClick: () => updates.openPage() })));
    }
    if (s.status === 'available' || s.status === 'error') out.append(h('div', h('button.upd-link', { type: 'button', onclick: () => { updates.skip(u.version); pop?.close(); } }, 'Skip this version')));
    return out;
  }

  function open(anchor) {
    if (pop?.el.isConnected) { pop.close(); return; }
    body = h('div', panel());
    pop = popover(anchor, body, { placement: 'bottom', align: 'end', width: Math.min(360, innerWidth - 16), cls: 'upd-popover', onClose: () => { pop = null; body = null; } });
  }
  const refresh = () => { if (body?.isConnected) { clear(body).append(panel()); } };

  bus.on('updates:changed', () => { paint(); refresh(); });
  bus.on('updates:open', () => { const b = slot.querySelector('.upd-btn'); if (b && !pop) open(b); });
  paint();
  return slot;
}
