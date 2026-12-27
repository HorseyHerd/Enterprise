// Styles for Enterprise Character. Panels follow the suite's light or dark look; the 3D view keeps a calm dark
// studio backdrop in both, so skin and hair colors read the same.
export const CSS = `
.char { display: flex; flex-direction: column; height: 100%; min-height: 0; position: relative; container-type: inline-size; container-name: char; }

/* ---------- start screen: presets ---------- */
.chars { flex: 1; overflow-y: auto; min-height: 0; }
.chars-in { max-width: 1180px; margin: 0 auto; padding: 32px 28px 64px; display: flex; flex-direction: column; gap: 14px; }
.chars-hero { display: flex; align-items: center; gap: 16px; }
.chars-logo { width: 52px; height: 52px; border-radius: 14px; background: #e0567a; color: #fff; display: grid; place-items: center; flex: none; box-shadow: 0 6px 18px rgba(224, 86, 122, .3); }
.chars-hero h1 { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.chars-hero p { margin: 2px 0 0; color: var(--text-2); }
.chars-ask { display: flex; align-items: center; gap: 10px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 12px; padding: 7px 7px 7px 14px; color: var(--text-3); }
.chars-ask:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(var(--accent-rgb), .18); }
.chars-ask input { flex: 1; background: transparent; border: 0; outline: none; font-size: 15px; height: 36px; color: var(--text); min-width: 0; }
.chars-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -4px; }
.chars-chip { height: 26px; padding: 0 11px; border-radius: 13px; border: 1px solid var(--line-2); background: transparent; color: var(--text-2); font-size: 12.5px; }
.chars-chip:hover { border-color: var(--accent); color: var(--text); }
.chars-sec { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.chars-sec h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-2); display: flex; align-items: center; gap: 8px; }
.chars-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 12px; }
.chars-card { display: flex; flex-direction: column; text-align: left; padding: 0; background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; color: var(--text); transition: border-color .1s, transform .1s; position: relative; }
.chars-card:hover { border-color: var(--line-3); transform: translateY(-1px); }
.chars-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chars-thumb { aspect-ratio: 4 / 5; background: radial-gradient(circle at 50% 38%, #3b414c, #1c1f25); display: grid; place-items: center; overflow: hidden; color: #9aa3b2; }
.chars-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.chars-name { padding: 8px 10px 9px; font-size: 13px; font-weight: 600; display: flex; flex-direction: column; gap: 1px; }
.chars-name small { font-weight: 400; color: var(--text-3); font-size: 11.5px; }
.chars-del { position: absolute; top: 6px; right: 6px; opacity: 0; background: rgba(0, 0, 0, .55); color: #fff; border-radius: 8px; }
.chars-card:hover .chars-del, .chars-card:focus-within .chars-del { opacity: 1; }
.chars-blank { color: var(--text-3); }

/* ---------- editor ---------- */
.char-work { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.char-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; scrollbar-width: none; }
.char-bar::-webkit-scrollbar { display: none; }
.char-title { height: 30px; min-width: 120px; max-width: 220px; flex: 0 1 200px; background: transparent; border: 1px solid transparent; border-radius: 7px; padding: 0 8px; color: var(--text); font-weight: 600; font-size: 14px; }
.char-title:hover { border-color: var(--line-2); } .char-title:focus { border-color: var(--accent); outline: none; background: var(--bg-2); }
.char-kind { font-size: 11.5px; color: var(--text-3); border: 1px solid var(--line-2); border-radius: 10px; padding: 1px 8px; white-space: nowrap; }
.char-main { flex: 1; display: flex; min-height: 0; position: relative; }
.char-left { width: 312px; flex: none; border-right: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; }
.char-right { width: 250px; flex: none; border-left: 1px solid var(--line); background: var(--bg-1); overflow-y: auto; min-height: 0; }
.char-left.off, .char-right.off { display: none; }
@container char (max-width: 1100px) { .char-right { width: 220px; } .char-left { width: 280px; } }
.char-center { flex: 1; min-width: 0; position: relative; background: radial-gradient(circle at 50% 36%, #3a404b, #1b1e24 72%); overflow: hidden; }
.char-host { position: absolute; inset: 0; }
.char-canvas { display: block; touch-action: none; outline: none; }
.char-center.placing .char-canvas { cursor: crosshair; }

.char-tabs { flex: none; padding: 6px 8px 0; }
.char-tabs .tabs { display: grid; grid-template-columns: repeat(auto-fit, minmax(46px, 1fr)); gap: 2px; padding: 0; overflow: visible; }
.char-tabs .tab { flex-direction: column; justify-content: center; gap: 3px; height: 46px; padding: 4px 2px 3px; font-size: 11.5px; min-width: 0; border-radius: 8px 8px 0 0; }
.char-tabs .tab span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.char-tabs .tab:hover { background: var(--bg-3); }
.char-search { flex: none; margin: 8px 10px 4px; display: flex; align-items: center; gap: 6px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 8px; padding: 0 8px; color: var(--text-3); }
.char-search input { flex: 1; height: 30px; background: transparent; border: 0; outline: none; color: var(--text); min-width: 0; }
.char-panel { flex: 1; overflow-y: auto; min-height: 0; padding: 0 0 24px; }
.char-panel .section-body { display: flex; flex-direction: column; gap: 10px; padding: 4px 12px 12px; }
.char-row { display: flex; flex-direction: column; gap: 2px; }
.char-row .slider { gap: 2px; }
.char-ends { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--text-3); margin-top: -2px; }
.char-color { display: flex; align-items: center; gap: 8px; min-height: 30px; }
.char-color > span { flex: 1; font-size: 12.5px; color: var(--text-2); }
.char-sw { width: 30px; height: 24px; border-radius: 6px; border: 1px solid var(--line-3); flex: none; cursor: pointer; padding: 0; position: relative; }
.char-sw.empty { background: repeating-linear-gradient(45deg, var(--bg-3), var(--bg-3) 4px, var(--bg-2) 4px, var(--bg-2) 8px) !important; }
.char-quick { display: flex; gap: 3px; flex-wrap: wrap; justify-content: flex-end; max-width: 150px; }
.char-quick button { width: 16px; height: 16px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .25); padding: 0; }
.char-quick button.on { box-shadow: 0 0 0 2px var(--bg-1), 0 0 0 3.5px var(--accent); }
.char-lbl { font-size: 12.5px; color: var(--text-2); }
.char-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.char-chip { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font-size: 12.5px; display: inline-flex; align-items: center; gap: 5px; }
.char-chip:hover { border-color: var(--line-3); color: var(--text); }
.char-chip.on { border-color: var(--accent); background: rgba(var(--accent-rgb), .14); color: var(--text); font-weight: 600; }
.char-none { font-size: 12.5px; color: var(--text-3); padding: 8px 2px; }
.char-sec-act { display: flex; gap: 2px; }

/* scars */
.char-scars { display: flex; flex-direction: column; gap: 8px; }
.char-scar { border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); }
.char-scar.on { border-color: var(--accent); }
.char-scar-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; cursor: pointer; }
.char-scar-head b { flex: 1; font-size: 12.5px; font-weight: 600; }
.char-scar-head small { color: var(--text-3); font-weight: 400; }
.char-scar-body { display: flex; flex-direction: column; gap: 8px; padding: 2px 10px 10px; }

/* right panel */
.char-right .section-body { padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.char-list { display: flex; flex-direction: column; gap: 4px; }
.char-item { display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: var(--text); text-align: left; width: 100%; }
.char-item:hover { background: var(--bg-2); } .char-item.on { border-color: var(--accent); background: rgba(var(--accent-rgb), .1); }
.char-item img, .char-item .char-ph { width: 34px; height: 42px; border-radius: 6px; object-fit: cover; background: #2a2f37; flex: none; display: grid; place-items: center; color: #8a93a2; }
.char-item span { flex: 1; min-width: 0; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.char-field { display: flex; flex-direction: column; gap: 4px; }
.char-field > span { font-size: 12px; color: var(--text-3); }
.char-field .select { width: 100%; }

/* overlays on the 3D view */
.char-status { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); background: rgba(16, 18, 22, .78); color: #e8ebf0; font-size: 12.5px; border-radius: 14px; padding: 5px 12px 5px 10px; display: flex; align-items: center; gap: 7px; pointer-events: none; opacity: 0; transition: opacity .15s; white-space: nowrap; }
.char-status.on { opacity: 1; }
.char-spin { width: 12px; height: 12px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, .25); border-top-color: #fff; animation: charspin .8s linear infinite; }
@keyframes charspin { to { transform: rotate(360deg); } }
.char-hint { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); background: rgba(16, 18, 22, .85); color: #fff; font-size: 13px; border-radius: 10px; padding: 8px 10px 8px 14px; display: none; align-items: center; gap: 10px; }
.char-center.placing .char-hint { display: flex; }
.char-views { position: absolute; right: 10px; bottom: 10px; display: flex; flex-direction: column; gap: 6px; }
.char-views button { width: 34px; height: 34px; border-radius: 9px; background: rgba(16, 18, 22, .62); color: #e3e7ee; border: 1px solid rgba(255, 255, 255, .1); display: grid; place-items: center; }
.char-views button:hover { background: rgba(16, 18, 22, .85); } .char-views button.on { color: #fff; border-color: rgba(255, 255, 255, .5); }
.char-fail { position: absolute; inset: 0; display: none; place-items: center; text-align: center; color: #dfe3ea; padding: 24px; }
.char-fail.on { display: grid; }

/* the color wheel */
.charcw-pop { position: fixed; z-index: 1000; background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 14px; box-shadow: 0 12px 40px rgba(0, 0, 0, .35); padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; width: 214px; }
.charcw-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
.charcw-x { width: 24px; height: 24px; border-radius: 6px; background: transparent; border: 0; color: var(--text-2); font-size: 18px; line-height: 1; }
.charcw-x:hover { background: var(--bg-3); }
.charcw { display: flex; flex-direction: column; gap: 8px; align-items: center; }
.charcw-wheel { position: relative; touch-action: none; cursor: crosshair; }
.charcw-disc { display: block; border-radius: 50%; }
.charcw-knob { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, .4), 0 1px 4px rgba(0, 0, 0, .4); pointer-events: none; }
.charcw-row { display: flex; align-items: center; gap: 8px; width: 100%; }
.charcw-lbl { font-size: 11.5px; color: var(--text-3); }
.charcw-bright { flex: 1; -webkit-appearance: none; appearance: none; height: 10px; border-radius: 5px; background: linear-gradient(90deg, #000, var(--full, #fff)); border: 1px solid var(--line-2); }
.charcw-bright::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 2px solid #444; }
.charcw-bright::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 2px solid #444; }
.charcw-prev { width: 28px; height: 28px; border-radius: 7px; border: 1px solid var(--line-3); flex: none; }
.charcw-hex { flex: 1; height: 28px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); padding: 0 8px; font-family: var(--mono, monospace); font-size: 12.5px; min-width: 0; }
.charcw-swatches { display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px; width: 100%; }
.charcw-sw { aspect-ratio: 1; border-radius: 6px; border: 1px solid rgba(0, 0, 0, .25); padding: 0; }
.charcw-sw.on { box-shadow: 0 0 0 2px var(--bg-1), 0 0 0 3.5px var(--accent); }
.charcw-empty { width: 100%; justify-content: center; } .charcw-empty.on { border-color: var(--accent); }

@media (max-width: 760px) {
  .chars-in { padding: 20px 14px 48px; } .chars-grid { grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
  .char-left, .char-right { width: auto; }
  .char-title { min-width: 90px; }
}
`;
