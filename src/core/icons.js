import DATA from './icon-data.js';

// Aliases for names that changed between Lucide releases, plus a few custom glyphs.
const ALIAS = {
  'trash-2': 'trash', music: 'eighth-notes', 'music-2': 'eighth-note', 'align-left': 'text-align-start', 'align-center': 'text-align-center',
  'align-right': 'text-align-end', 'align-justify': 'text-align-justify-start', 'file-audio': 'file-music', 'file-video': 'film', history: 'rotate-ccw-clock',
  'circle-help': 'circle-question-mark', 'circle-alert': 'circle-exclamation-point', 'triangle-alert': 'triangle-exclamation-point', filter: 'list-filter',
  waves: 'waves-horizontal', 'play-circle': 'circle-play', 'stop-circle': 'circle-stop', 'pause-circle': 'circle-pause', 'indent-increase': 'list-indent-increase',
  'indent-decrease': 'list-indent-decrease', 'wrap-text': 'text-wrap', text: 'type', 'wand-2': 'wand', 'link-2': 'link-horizontal', unlink: 'link-off',
  'person-standing': 'person-arms-spread', smile: 'face-slightly-smiling',
};
const CUSTOM = {
  // glyphs for Enterprise Character (drawn for Enterprise, 24×24 strokes)
  'paw-print': '<circle cx="6.5" cy="10" r="1.8"/><circle cx="10" cy="5.8" r="1.8"/><circle cx="14.5" cy="5.8" r="1.8"/><circle cx="18" cy="10" r="1.8"/><path d="M8.2 18.2c0-2.8 1.9-5.7 4-5.7s4 2.9 4 5.7c0 1.5-1.3 2.3-2.6 1.9-.9-.3-1.9-.3-2.8 0-1.3.4-2.6-.4-2.6-1.9z"/>',
  shirt: '<path d="M9 3.5 4 6l-1.5 5 3 1.2L7 10v10.5h10V10l1.5 2.2 3-1.2L20 6l-5-2.5a3 3 0 0 1-6 0z"/>',
  pin: '<path d="M12 16.5V22"/><path d="M9 3h6l-1 6.2 3.4 3.3v2.3H6.6v-2.3L10 9.2z"/>', // a push pin (cloth held in place)
  character: '<circle cx="12" cy="7" r="3.6"/><path d="M5 21v-1.5A6.5 6.5 0 0 1 11.5 13h1A6.5 6.5 0 0 1 19 19.5V21"/><path d="M9.2 5.6c1.6.9 4 1 5.6 0"/>',
  scar: '<path d="M5 18 19 6"/><path d="m7.5 13.5 2.5 3"/><path d="m11 10.5 2.5 3"/><path d="m14.5 7.5 2.5 3"/>',
  // Enterprise Texture: a box with a checkered side and a stroke of paint (drawn for Enterprise, 24×24 strokes)
  texture: '<path d="M12 2.8 20 7.2v9.6L12 21.2 4 16.8V7.2z"/><path d="M4 7.2 12 11.6 20 7.2"/><path d="M12 11.6v9.6"/><path d="M16 9.4V19"/><path d="m12 16.4 8-4.4"/><path d="M5.8 12.6c1.4-.4 2.7.5 4.3.2"/>',
  // furniture and building glyphs for Enterprise Floor Plan (drawn for Enterprise, 24×24 strokes)
  'floor-plan': '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v6"/><path d="M12 14v7"/><path d="M12 14h9"/><path d="M12 9a5 5 0 0 1 5 5"/>',
  sofa: '<path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/><path d="M3 12a2 2 0 0 1 3 1.7V15h12v-1.3a2 2 0 1 1 3 1.7V18H3v-2.6A2 2 0 0 1 3 12z"/><path d="M5 18v2"/><path d="M19 18v2"/>',
  'bed-double': '<path d="M3 20v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7"/><path d="M5 11V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/><path d="M3 17h18"/><path d="M7.5 11V8.5h3.5V11"/><path d="M13 11V8.5h3.5V11"/>',
  bath: '<path d="M3 12h18v2a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z"/><path d="M6 12V6a2 2 0 0 1 3.7-1"/><path d="m7 20-1 2"/><path d="m17 20 1 2"/>',
  'door-open': '<path d="M3 21h18"/><path d="M6 21V3h8"/><path d="m14 3 5 2v16"/><path d="M16 12v.01"/>',
  'door-closed': '<path d="M3 21h18"/><path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M15 12v.01"/>',
  stairs: '<path d="M3 21h5v-5h5v-5h5V6h3"/><path d="M3 21v-3"/>',
  toilet: '<path d="M6 3h7v6H6z"/><path d="M4 9h14a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="m9 14-1 7h7l-1-7"/>',
  lamp: '<path d="M8 2h8l3 8H5z"/><path d="M12 10v10"/><path d="M8 21h8"/>',
  stove: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="2.2"/><circle cx="15.5" cy="8.5" r="2.2"/><circle cx="8.5" cy="15.5" r="2.2"/><circle cx="15.5" cy="15.5" r="2.2"/>',
  fridge: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 10h14"/><path d="M9 5v2"/><path d="M9 13v3"/>',
  washer: '<rect x="3" y="2" width="18" height="20" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M7 6h.01"/><path d="M11 6h.01"/>',
  'window-frame': '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v18"/><path d="M3 12h18"/>',
  'window-wide': '<rect x="2" y="6" width="20" height="12" rx="1"/><path d="M8.5 6v12"/><path d="M15.5 6v12"/>',
  'window-tall': '<rect x="7" y="2" width="10" height="20" rx="1"/><path d="M7 9h10"/><path d="M12 9v13"/>',
  'garage-door': '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-9h10v9"/><path d="M7 15h10"/><path d="M7 18h10"/>',
  'wall-draw': '<path d="M3 17 9 5l12 6"/><circle cx="3" cy="17" r="1.6"/><circle cx="9" cy="5" r="1.6"/><circle cx="21" cy="11" r="1.6"/>',
  'room-draw': '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 3"/><path d="M4 4h6"/><path d="M4 4v6"/><path d="M20 20h-6"/><path d="M20 20v-6"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z"/><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  'flip-horizontal-2': '<path d="m3 7 5 5-5 5V7"/><path d="m21 7-5 5 5 5V7"/><path d="M12 20v2"/><path d="M12 14v2"/><path d="M12 8v2"/><path d="M12 2v2"/>',
  'flip-vertical-2': '<path d="m17 3-5 5-5-5h10"/><path d="m17 21-5-5-5 5h10"/><path d="M4 12H2"/><path d="M10 12H8"/><path d="M16 12h-2"/><path d="M22 12h-2"/>',
  // A dashed selection edge with a round brush tip that adds to it.
  'selection-brush': '<path d="M4 13V8a4 4 0 0 1 4-4h5" stroke-dasharray="2.6 2.4"/><circle cx="15" cy="15" r="6"/><path d="M15 12.2v5.6M12.2 15h5.6"/>',
  'ai-select': '<path d="M4 7V5a1 1 0 0 1 1-1h2"/><path d="M17 4h2a1 1 0 0 1 1 1v2"/><path d="M20 17v2a1 1 0 0 1-1 1h-2"/><path d="M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="12" cy="9" r="2.5"/><path d="M7.5 17c.8-2.4 2.4-3.5 4.5-3.5s3.7 1.1 4.5 3.5"/><path d="M19.5 1.5l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"/>',
  enterprise: '<path d="M4 6.5 12 2l8 4.5v11L12 22l-8-4.5z"/><path d="M9 8.2v7.6M9 8.2h6.3M9 12h5M9 15.8h6.3"/>',
  sphere: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="9" ry="3.5"/><path d="M12 3a12 12 0 0 1 0 18"/>',
  plane3d: '<path d="M2 15 8 9h14l-6 6z"/>',
  'key-frame': '<path d="M12 3 21 12 12 21 3 12z"/>',
  signature: '<path d="M3 16.5c2.2-.6 3.6-8.5 5.6-8.5 1.6 0 .4 7 2.4 7 1.5 0 2-3.2 3.4-3.2 1.1 0 .9 2.2 2.1 2.2.9 0 1.6-.9 2.5-1.6"/><path d="M3 20.5h18"/>',
  'sticky-note': '<path d="M5 3h14a2 2 0 0 1 2 2v9.5L14.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 21v-5a1.5 1.5 0 0 1 1.5-1.5H21"/>',
  printer: '<path d="M6.5 9V3.5h11V9"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/><path d="M17.5 12h.01"/>',
  redact: '<rect x="3" y="5" width="18" height="5.5" rx="1"/><path d="M6 7.75h12" stroke-width="3.2"/><path d="M3 15h8M3 19h13M14.5 15H21"/>',
  // chart types for Enterprise Data
  'chart-bar': '<path d="M3 3v18h18"/><path d="M7 7.5h10"/><path d="M7 12h6.5"/><path d="M7 16.5h12"/>',
  'chart-bubble': '<path d="M3 3v18h18"/><circle cx="9" cy="14.5" r="2.5"/><circle cx="16" cy="9" r="3.5"/><circle cx="17.5" cy="16.5" r="1.5"/>',
  'chart-segmented': '<rect x="2.5" y="8" width="8.5" height="8" rx="1.5"/><rect x="12.5" y="8" width="5" height="8" rx="1.5"/><rect x="19" y="8" width="2.5" height="8" rx="1"/>',
  'chart-donut': '<path d="M12 3a9 9 0 1 1-9 9"/><path d="M12 3a9 9 0 0 0-9 9h4.5A4.5 4.5 0 0 1 12 7.5z"/><circle cx="12" cy="12" r="4.5"/>',
  'chart-treemap': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/><path d="M12 12.5h9"/><path d="M16.5 12.5V21"/>',
  'chart-histogram': '<path d="M3 3v18h18"/><path d="M6.5 21v-4h3v4"/><path d="M9.5 21V9h3v12"/><path d="M12.5 21v-8h3v8"/><path d="M15.5 21v-3h3v3"/>',
  'chart-box': '<path d="M8 3v4M8 17v4M16 5v3M16 16v4"/><rect x="5" y="7" width="6" height="10" rx="1"/><rect x="13" y="8" width="6" height="8" rx="1"/><path d="M5 12.5h6M13 11h6"/>',
  'trending-up': '<path d="M3 17.5 9.5 11l4 4L21 7.5"/><path d="M15.5 7.5H21V13"/>',
  'trending-down': '<path d="M3 6.5 9.5 13l4-4L21 16.5"/><path d="M15.5 16.5H21V11"/>',
  'sort-asc': '<path d="M7 20V4"/><path d="m3 8 4-4 4 4"/><path d="M13 6h3M13 12h5.5M13 18h8"/>',
  'flask-conical': '<path d="M9 3h6"/><path d="M10 3v6.2L4.7 18.4A1.7 1.7 0 0 0 6.2 21h11.6a1.7 1.7 0 0 0 1.5-2.6L14 9.2V3"/><path d="M7.4 15h9.2"/>',
  'list-x': '<path d="M3 6h12M3 12h12M3 18h7"/><path d="m15 15 6 6M21 15l-6 6"/>',
  'copy-minus': '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/><path d="M12 14.5h5"/>',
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
