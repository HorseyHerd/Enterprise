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
.vtools .tool-group { position: relative; }
.vtools .tool-group::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 0; height: 0; border-left: 4px solid transparent; border-bottom: 4px solid currentColor; opacity: .55; }
.vtools .photo-qm-btn { margin-top: 2px; flex: none; }
.vtools .photo-qm-btn.active { color: #ff4d5e; }
.qm-chip { display: inline-flex; align-items: center; gap: 5px; background: rgba(255, 60, 80, .16); border-color: rgba(255, 60, 80, .5); }
.photo-hsrc { width: 20px; height: 20px; flex: none; display: grid; place-items: center; border: 0; border-radius: 5px; background: transparent; color: var(--text-3); opacity: .35; cursor: pointer; padding: 0; margin-right: 2px; }
.photo-hsrc:hover { opacity: .8; background: var(--bg-3); }
.photo-hsrc.on { opacity: 1; color: var(--accent); }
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
.photo-stage-wrap.rulers-on { padding: 20px 0 0 20px; }
.photo-stage-wrap.rulers-on .photo-zoom { left: 32px; }
.photo-ruler { position: absolute; z-index: 2; display: block; touch-action: none; --ruler-bg: var(--bg-1); --ruler-page: var(--bg-2); --ruler-fg: var(--text-3); --ruler-cursor: var(--accent); }
.photo-ruler.top { top: 0; left: 20px; right: 0; height: 20px; width: calc(100% - 20px); cursor: ns-resize; }
.photo-ruler.left { top: 20px; left: 0; bottom: 0; width: 20px; height: calc(100% - 20px); cursor: ew-resize; }
.photo-ruler-corner { position: absolute; z-index: 2; top: 0; left: 0; width: 20px; height: 20px; background: var(--bg-1); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.photo-layout-presets { display: flex; flex-wrap: wrap; gap: 6px; }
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
.layer-actions .btn-icon { width: 27px; height: 28px; }
.layer-list { position: relative; }
.layer-row.picked { background: rgba(var(--accent-rgb), .07); border-color: rgba(var(--accent-rgb), .25); }
.layer-row.group .layer-name { font-weight: 600; }
.layer-row .layer-twisty { width: 18px; height: 18px; margin: 0 -4px 0 -2px; color: var(--text-2); }
.layer-clip { color: var(--text-3); display: inline-flex; margin: 0 -2px 0 2px; }
.layer-name.base .layer-label { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--text-3); }
.layer-label { overflow: hidden; text-overflow: ellipsis; }
.layer-count { font-size: 10px; color: var(--text-3); background: var(--bg-3); border-radius: 8px; padding: 0 5px; font-weight: 500; flex: none; }
.layer-fx { flex: none; font: italic 600 11px/1 var(--font, system-ui); color: var(--accent); background: rgba(var(--accent-rgb), .12); border: 1px solid rgba(var(--accent-rgb), .35); border-radius: 5px; padding: 2px 5px; cursor: pointer; }
.layer-fx:hover { background: rgba(var(--accent-rgb), .22); }
.layer-lock { color: var(--text-3); display: inline-flex; flex: none; }
.layer-grip { color: var(--text-3); display: inline-flex; flex: none; cursor: grab; opacity: 0; touch-action: none; }
.layer-row:hover .layer-grip, .layer-row.sel .layer-grip { opacity: .8; }
@media (pointer: coarse) { .layer-grip { opacity: .8; padding: 4px; } }
.layer-thumb.folder { width: 32px; color: #d4a72c; }
.layer-thumb.fillthumb { width: 32px; }
.layer-list.dragging { cursor: grabbing; user-select: none; }
.layer-list.dragging .layer-row:hover { background: none; }
.layer-row.drop-into { background: rgba(var(--accent-rgb), .18); border-color: var(--accent); }
.layer-drop { position: absolute; right: 8px; height: 2px; background: var(--accent); border-radius: 2px; display: none; pointer-events: none; box-shadow: 0 0 0 1px var(--bg-1); }
.layer-sliders { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.layer-locks { align-items: center; gap: 4px; }
.layer-locks .btn { padding: 0 6px; height: 24px; }
.layer-picked { margin-left: auto; color: var(--accent); }
.layer-actions { display: flex; flex-wrap: wrap; gap: 1px; padding: 8px; border-top: 1px solid var(--line); margin-top: 8px; position: sticky; bottom: 0; background: var(--bg-1); }
.preset.on { border-color: var(--accent); color: var(--text); }
.preset-list { display: flex; flex-wrap: wrap; gap: 6px; }
.filter-list { display: flex; flex-direction: column; gap: 1px; }
.photo-flist { max-height: min(42vh, 380px); overflow: auto; border: 1px solid var(--line); border-radius: 10px; padding: 2px 4px 6px; }
.photo-fgroup { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); padding: 10px 8px 4px; }
.photo-fcard { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; background: var(--bg-2); }
.photo-fcard-title { font-weight: 600; }
.photo-fwhere { display: flex; align-items: center; gap: 6px; color: var(--accent); }
.photo-nav, .photo-info { position: absolute; right: 12px; z-index: 3; background: var(--bg-1); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow-2, 0 6px 24px rgba(0,0,0,.25)); padding: 6px 8px 8px; }
.photo-nav { bottom: 12px; }
.photo-genbar { position: absolute; left: 0; top: 0; z-index: 4; display: flex; align-items: center; gap: 4px; padding: 4px 4px 4px 10px; max-width: min(560px, calc(100% - 16px));
  background: var(--bg-1); border: 1px solid var(--line-2, var(--line)); border-radius: 12px; box-shadow: var(--shadow-2, 0 6px 24px rgba(0,0,0,.25)); }
.photo-genbar[hidden] { display: none; }
.photo-genbar.docked { left: 8px; right: 8px; top: auto; bottom: 8px; max-width: none; }
.photo-genbar > * { flex: none; }
.genbar-icon { display: inline-flex; color: var(--accent); }
.photo-genbar .genbar-input { flex: 1 1 auto; width: 300px; min-width: 120px; height: 30px; border: none; background: transparent; box-shadow: none; padding: 0 6px; }
.photo-genbar .genbar-input:focus { outline: none; box-shadow: none; }
.genbar-progress { flex: 1 1 auto; width: 300px; min-width: 120px; display: flex; flex-direction: column; gap: 3px; padding: 0 6px; }
.genbar-progress .progress { height: 4px; }
.genbar-status { font-size: 11.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.genbar-tries { display: flex; align-items: center; gap: 0; }
.genbar-count { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--text-2); min-width: 34px; text-align: center; }
.photo-genbar [hidden] { display: none !important; }
.photo-info { top: 12px; min-width: 190px; }
.photo-stage-wrap.rulers-on .photo-info { top: 32px; }
.photo-float-head { display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; margin-bottom: 4px; }
.photo-nav-pic { display: block; margin: 0 auto; cursor: crosshair; border-radius: 4px; background: var(--bg-2); touch-action: none; }
.photo-nav-row { display: flex; align-items: center; gap: 2px; margin-top: 6px; }
.photo-nav-zoom { flex: 1; min-width: 0; }
.photo-info-grid { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-size: 12px; font-variant-numeric: tabular-nums; }
.photo-chanchip { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 3; background: var(--accent); color: #fff; }
.photo-stage-wrap.rulers-on .photo-chanchip { top: 32px; }
.photo-chanlist .list-row { gap: 8px; }
.photo-chanthumb { display: inline-flex; width: 44px; height: 30px; align-items: center; justify-content: center; background: var(--bg-2); border-radius: 4px; overflow: hidden; flex: none; }
.photo-chanthumb canvas { max-width: 44px; max-height: 30px; }
.photo-selprev-wrap { display: flex; justify-content: center; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px; }
.photo-selprev { max-width: 100%; max-height: 260px; cursor: crosshair; image-rendering: auto; border-radius: 4px; }
.ai-action { display: flex; gap: 12px; align-items: flex-start; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); }
.ai-action:hover { border-color: rgba(var(--accent-rgb), .6); }
.ai-action-icon { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .14); color: var(--accent); flex: none; }
.ai-action-title { font-weight: 600; display: flex; align-items: center; }
.history-list { display: flex; flex-direction: column; gap: 1px; }
`;
