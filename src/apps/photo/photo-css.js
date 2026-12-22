export const CSS = `
.photo { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.photo .app-layout { flex: 1; min-height: 0; }
.photo-options { min-height: 44px; gap: 6px; }
.photo-options > * { flex: none; }
.photo-options .select { width: auto; min-width: 110px; max-width: 180px; height: 28px; }
.photo-options { overflow-x: auto; scrollbar-width: thin; }
.photo-tool-name { display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text); white-space: nowrap; padding: 0 4px; }
.opt-label { color: var(--text-3); font-size: 12px; white-space: nowrap; }
.opt-hint { color: var(--text-3); font-size: 12px; white-space: nowrap; }
.opt-slider { width: 130px; flex: none; flex-direction: row !important; align-items: center; gap: 6px !important; }
.opt-slider.sm { width: 96px; }
.opt-slider .slider-val { min-width: 34px; text-align: right; }
.opt-prompt { width: 200px; flex: none; } .opt-prompt .input { height: 28px; }
.vtools-sep { height: 1px; background: var(--line); margin: 4px 6px; flex: none; }
.vtools .ai-tool { color: var(--accent); position: relative; }
.vtools .ai-tool::after { content: ''; position: absolute; right: 4px; bottom: 4px; width: 0; height: 0; border-left: 4px solid transparent; border-bottom: 4px solid currentColor; opacity: .7; }
.photo-colors { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 4px 0; }
.photo-colors .color-input { width: 26px; height: 26px; }
.photo-doctabs { display: flex; align-items: center; gap: 2px; padding: 4px 6px 0; background: var(--bg-1); border-bottom: 1px solid var(--line); overflow-x: auto; flex: none; scrollbar-width: none; }
.photo-doctab { display: flex; align-items: center; gap: 6px; padding: 4px 4px 4px 10px; border-radius: 8px 8px 0 0; color: var(--text-2); cursor: pointer; white-space: nowrap; border: 1px solid transparent; border-bottom: 0; }
.photo-doctab.on { background: var(--bg); color: var(--text); border-color: var(--line); }
.photo-doctab span { max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.photo-stage-wrap { position: relative; flex: 1; min-height: 0; display: flex; }
.photo-stage { touch-action: none; }
.photo-canvas { display: block; position: absolute; inset: 0; }
.photo-over { display: block; position: absolute; inset: 0; pointer-events: none; }
.photo-empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--bg); }
.photo-zoom { position: absolute; left: 12px; bottom: 12px; background: var(--bg-2); }
.photo-side { width: 320px; }
.photo-tabs { padding: 0 4px; } .photo-tabs .tab { padding: 9px 7px 8px; font-size: 12px; }
.photo-panel-body .pad { padding: 12px; }
.pad { padding: 12px; }
.layer-list { display: flex; flex-direction: column; gap: 2px; padding: 0 8px; }
.layer-row { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 8px; cursor: pointer; border: 1px solid transparent; }
.layer-row:hover { background: var(--bg-3); }
.layer-row.sel { background: rgba(var(--accent-rgb), .14); border-color: rgba(var(--accent-rgb), .4); }
.layer-thumb { width: 46px; height: 32px; border-radius: 4px; overflow: hidden; background: var(--checker); flex: none; border: 1px solid var(--line-2); }
.layer-thumb canvas { display: block; }
.layer-thumb.adj { display: grid; place-items: center; background: var(--bg-3); color: var(--text-2); width: 32px; }
.layer-thumb.mask { background: #000; cursor: pointer; }
.layer-thumb.edit { outline: 2px solid var(--accent); outline-offset: 1px; }
.layer-thumb.mask.off { opacity: .45; background-image: linear-gradient(45deg, transparent 46%, #e5484d 46%, #e5484d 54%, transparent 54%); }
.layer-row.off .layer-thumb, .layer-row.off .layer-name { opacity: .5; }
.photo-props { border-top: 1px solid var(--line); margin-top: 6px; }
.props-title { display: inline-flex; align-items: center; gap: 6px; }
.mask-chip { display: inline-flex; align-items: center; gap: 5px; background: rgba(var(--accent-rgb), .16); border-color: rgba(var(--accent-rgb), .5); }
.layer-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 5px; }
.layer-actions .btn-icon { width: 28px; height: 28px; }
.layer-actions { display: flex; flex-wrap: wrap; gap: 1px; padding: 8px; border-top: 1px solid var(--line); margin-top: 8px; position: sticky; bottom: 0; background: var(--bg-1); }
.preset.on { border-color: var(--accent); color: var(--text); }
.preset-list { display: flex; flex-wrap: wrap; gap: 6px; }
.filter-list { display: flex; flex-direction: column; gap: 1px; }
.ai-action { display: flex; gap: 12px; align-items: flex-start; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); }
.ai-action:hover { border-color: rgba(var(--accent-rgb), .6); }
.ai-action-icon { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .14); color: var(--accent); flex: none; }
.ai-action-title { font-weight: 600; display: flex; align-items: center; }
.history-list { display: flex; flex-direction: column; gap: 1px; }
`;
