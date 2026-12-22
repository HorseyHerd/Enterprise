import DATA from './icon-data.js';

// Aliases for names that changed between Lucide releases, plus a few custom glyphs.
const ALIAS = {
  'trash-2': 'trash', music: 'eighth-notes', 'music-2': 'eighth-note', 'align-left': 'text-align-start', 'align-center': 'text-align-center',
  'align-right': 'text-align-end', 'align-justify': 'text-align-justify-start', 'file-audio': 'file-music', 'file-video': 'film', history: 'rotate-ccw-clock',
  'circle-help': 'circle-question-mark', 'circle-alert': 'circle-exclamation-point', 'triangle-alert': 'triangle-exclamation-point', filter: 'list-filter',
  waves: 'waves-horizontal', 'play-circle': 'circle-play', 'stop-circle': 'circle-stop', 'pause-circle': 'circle-pause', 'indent-increase': 'list-indent-increase',
  'indent-decrease': 'list-indent-decrease', 'wrap-text': 'text-wrap', text: 'type', 'wand-2': 'wand', 'link-2': 'link-horizontal', unlink: 'link-off',
  'person-standing': 'person-arms-spread',
};
const CUSTOM = {
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z"/><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  'flip-horizontal-2': '<path d="m3 7 5 5-5 5V7"/><path d="m21 7-5 5 5 5V7"/><path d="M12 20v2"/><path d="M12 14v2"/><path d="M12 8v2"/><path d="M12 2v2"/>',
  'flip-vertical-2': '<path d="m17 3-5 5-5-5h10"/><path d="m17 21-5-5-5 5h10"/><path d="M4 12H2"/><path d="M10 12H8"/><path d="M16 12h-2"/><path d="M22 12h-2"/>',
  'ai-select': '<path d="M4 7V5a1 1 0 0 1 1-1h2"/><path d="M17 4h2a1 1 0 0 1 1 1v2"/><path d="M20 17v2a1 1 0 0 1-1 1h-2"/><path d="M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="12" cy="9" r="2.5"/><path d="M7.5 17c.8-2.4 2.4-3.5 4.5-3.5s3.7 1.1 4.5 3.5"/><path d="M19.5 1.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"/>',
  enterprise: '<path d="M4 6.5 12 2l8 4.5v11L12 22l-8-4.5z"/><path d="M9 8.2v7.6M9 8.2h6.3M9 12h5M9 15.8h6.3"/>',
  sphere: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="9" ry="3.5"/><path d="M12 3a12 12 0 0 1 0 18"/>',
  plane3d: '<path d="M2 15 8 9h14l-6 6z"/>',
  'key-frame': '<path d="M12 3 21 12 12 21 3 12z"/>',
  signature: '<path d="M3 16.5c2.2-.6 3.6-8.5 5.6-8.5 1.6 0 .4 7 2.4 7 1.5 0 2-3.2 3.4-3.2 1.1 0 .9 2.2 2.1 2.2.9 0 1.6-.9 2.5-1.6"/><path d="M3 20.5h18"/>',
  'sticky-note': '<path d="M5 3h14a2 2 0 0 1 2 2v9.5L14.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 21v-5a1.5 1.5 0 0 1 1.5-1.5H21"/>',
  printer: '<path d="M6.5 9V3.5h11V9"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/><path d="M17.5 12h.01"/>',
  redact: '<rect x="3" y="5" width="18" height="5.5" rx="1"/><path d="M6 7.75h12" stroke-width="3.2"/><path d="M3 15h8M3 19h13M14.5 15H21"/>',
};

export function iconSvg(name, size = 16) {
  const inner = CUSTOM[name] || DATA[ALIAS[name] || name] || DATA['circle-dot'] || '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/** Returns an inline SVG element for a Lucide icon name. */
export function icon(name, size = 16, cls = '') {
  const t = document.createElement('template');
  t.innerHTML = iconSvg(name, size);
  const el = t.content.firstChild;
  el.classList.add('ico'); if (cls) el.classList.add(...cls.split(' '));
  return el;
}

export const hasIcon = (n) => !!(CUSTOM[n] || DATA[ALIAS[n] || n]);
