// Styles for Enterprise Data. Chart styles first (charts.js draws the SVG; these style the tooltip and
// hover states), then the app.
export const CHART_CSS = `
.dc-chart { position: relative; outline: none; user-select: none; -webkit-user-select: none; }
.dc-chart svg { display: block; overflow: visible; }
.dc-chart:focus-visible { box-shadow: 0 0 0 2px var(--accent, #94a3b8); border-radius: 6px; }
.dc-chart .dc-mark { transition: filter .12s ease, opacity .12s ease; }
.dc-chart .dc-mark.dc-hot { filter: brightness(1.12) saturate(1.05); }
:root[data-theme="light"] .dc-chart .dc-mark.dc-hot { filter: brightness(1.08) saturate(1.1); }
.dc-chart .dc-legend-item:hover text { fill: var(--text, #e9ebf0); }
.dc-tip { position: absolute; left: 0; top: 0; z-index: 5; pointer-events: none; min-width: 120px; max-width: 280px;
  padding: 8px 10px; border-radius: 8px; background: var(--bg-3, #1e2127); color: var(--text, #e9ebf0);
  border: 1px solid var(--line-2, #343944); box-shadow: 0 8px 24px rgba(0,0,0,.28); font-size: 12px; line-height: 1.35; }
:root[data-theme="light"] .dc-tip { background: #ffffff; border-color: rgba(11,11,11,.12); box-shadow: 0 8px 24px rgba(15,23,42,.14); }
.dc-tip[hidden] { display: none; }
.dc-tip-h { color: var(--text-2, #aab0bc); font-size: 11px; margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dc-tip-r { display: flex; align-items: center; gap: 7px; white-space: nowrap; padding: 1px 0; }
.dc-tip-r b { font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text, #e9ebf0); }
.dc-tip-r span { color: var(--text-2, #aab0bc); overflow: hidden; text-overflow: ellipsis; }
.dc-tip-r.muted b { font-weight: 500; color: var(--text-2, #aab0bc); }
.dc-tip-f { margin-top: 4px; color: var(--text-3, #737a87); font-size: 11px; }
.dc-key { flex: none; width: 12px; height: 2px; border-radius: 1px; background: var(--c); }
.dc-key.dash { background: repeating-linear-gradient(90deg, var(--c) 0 4px, transparent 4px 6px); }
`;
