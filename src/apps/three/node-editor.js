// Node-based visual script editor for Enterprise Engine.
import { h, clear, injectCSS, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, contextMenu, dropdown, modal, toast } from '../../core/ui.js';
import { NODE_TYPES, CATEGORIES, newNode, portsOf, isExec, compileGraph } from './nodes-core.js';

const CSS = `
.ne { position: relative; flex: 1; overflow: hidden; background: var(--bg); background-image: radial-gradient(color-mix(in srgb, var(--text-3) 35%, transparent) 1px, transparent 1px); background-size: 22px 22px; cursor: grab; outline: none; }
.ne.panning { cursor: grabbing; }
.ne-canvas { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.ne-links { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
.ne-links path { fill: none; stroke-width: 2.4; }
.ne-links path.exec { stroke: var(--text-2); stroke-width: 3; }
.ne-node { position: absolute; min-width: 170px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: 0 6px 18px rgba(0,0,0,.25); font-size: 12px; cursor: default; user-select: none; }
.ne-node.sel { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent), 0 6px 18px rgba(0,0,0,.25); }
.ne-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 9px 9px 0 0; color: #fff; font-weight: 650; cursor: move; }
.ne-head .grow { flex: 1; } .ne-head button { color: #fff; opacity: .7; }
.ne-body { padding: 6px 0; display: flex; flex-direction: column; gap: 4px; }
.ne-row { display: flex; align-items: center; gap: 6px; padding: 0 10px; min-height: 22px; position: relative; color: var(--text-2); }
.ne-row.out { justify-content: flex-end; }
.ne-row.flow { justify-content: space-between; min-height: 18px; color: var(--text-3); font-size: 11px; }
.ne-row input, .ne-row select { height: 22px; font-size: 11.5px; padding: 0 6px; border-radius: 5px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text); min-width: 0; }
.ne-row input[type=number] { width: 64px; } .ne-row input[type=text] { width: 120px; } .ne-row input[type=color] { width: 40px; padding: 0 2px; }
.ne-port { position: absolute; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--bg-2); cursor: crosshair; top: 50%; margin-top: -6px; }
.ne-port.in { left: -7px; } .ne-port.out { right: -7px; }
.ne-port.exec { border-radius: 2px; width: 11px; height: 11px; transform: rotate(45deg); background: var(--text-2); }
.ne-port:hover { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 50%, transparent); }
.ne-tools { position: absolute; top: 8px; left: 8px; display: flex; gap: 4px; z-index: 2; }
.ne-status { position: absolute; bottom: 8px; left: 8px; font-size: 11.5px; color: var(--text-3); z-index: 2; background: color-mix(in srgb, var(--bg-1) 85%, transparent); padding: 3px 8px; border-radius: 6px; }
.ne-empty { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; color: var(--text-3); font-size: 13px; text-align: center; white-space: pre-line; line-height: 1.6; }
`;
const KIND_COLOR = { number: '#4fb3ff', text: '#f0a35a', boolean: '#e5484d', object: '#a78bfa', any: '#9aa1ab' };

export function createNodeEditor({ onChange, actions = () => [], clips = () => [] }) {
  injectCSS('node-editor', CSS);
  let graph = { nodes: [], links: [] }; let view = { x: 40, y: 30, z: 1 }; let sel = null; const nodeEls = new Map();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.classList.add('ne-links');
  const canvas = h('div.ne-canvas'); canvas.append(svg);
  const status = h('div.ne-status'); const empty = h('div.ne-empty', 'Right-click to add blocks.\nStart with an event like “When the game starts”, then connect actions to it.');
  const root = h('div.ne', { tabIndex: 0 }, canvas, h('div.ne-tools', button({ icon: 'plus', label: 'Add block', size: 'sm', onClick: (e) => dropdown(e.currentTarget, addMenu(screenToGraph(innerCenter())), { minWidth: 230 }) }), iconBtn('focus', 'Fit all blocks', () => fit(), { size: 'sm' }), iconBtn('code', 'Show the generated code', () => showCode(), { size: 'sm' })), status, empty);
  const emit = () => { renderStatus(); onChange?.(graph); };
  const apply = () => { canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; };
  const innerCenter = () => { const r = root.getBoundingClientRect(); return { x: r.left + r.width / 2 - 80, y: r.top + r.height / 2 - 40 }; };
  const screenToGraph = (p) => { const r = root.getBoundingClientRect(); return { x: (p.x - r.left - view.x) / view.z, y: (p.y - r.top - view.y) / view.z }; };

  function addMenu(at) {
    const cats = {}; for (const [type, d] of Object.entries(NODE_TYPES)) (cats[d.cat] ||= []).push([type, d]);
    return Object.entries(cats).map(([cat, list]) => ({ label: cat, icon: { Events: 'zap', Actions: 'play', Physics: 'magnet', Game: 'heart', Logic: 'split', Values: 'hash', Math: 'calculator' }[cat], submenu: list.map(([type, d]) => ({ label: d.label, onClick: () => { const nd = newNode(type, at.x, at.y); graph.nodes.push(nd); sel = nd.id; render(); emit(); } })), subWidth: 230 }));
  }
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('.ne-node')) return; contextMenu(e, addMenu(screenToGraph({ x: e.clientX, y: e.clientY })), { minWidth: 200 }); });
  // Pan (drag background) and zoom (wheel)
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ne-node, .ne-tools, button')) return; root.focus(); if (sel) { sel = null; markSel(); }
    if (e.button !== 0 && e.button !== 1) return; const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y; root.classList.add('panning'); root.setPointerCapture(e.pointerId);
    const mv = (ev) => { view.x = ox + ev.clientX - sx; view.y = oy + ev.clientY - sy; apply(); }; const up = () => { root.classList.remove('panning'); root.removeEventListener('pointermove', mv); root.removeEventListener('pointerup', up); };
    root.addEventListener('pointermove', mv); root.addEventListener('pointerup', up);
  });
  root.addEventListener('wheel', (e) => { e.preventDefault(); const r = root.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; const z = clamp(view.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.3, 2); view.x = mx - ((mx - view.x) * z) / view.z; view.y = my - ((my - view.y) * z) / view.z; view.z = z; apply(); }, { passive: false });
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/INPUT|SELECT/.test(e.target.tagName)) { removeNode(sel); } });

  function removeNode(id) { graph.nodes = graph.nodes.filter((n) => n.id !== id); graph.links = graph.links.filter((l) => l.from[0] !== id && l.to[0] !== id); if (sel === id) sel = null; render(); emit(); }
  function markSel() { for (const [id, el] of nodeEls) el.classList.toggle('sel', id === sel); }
  function render() {
    for (const el of nodeEls.values()) el.remove(); nodeEls.clear();
    for (const node of graph.nodes) canvas.append(nodeEl(node));
    empty.style.display = graph.nodes.length ? 'none' : ''; requestAnimationFrame(drawLinks); renderStatus();
  }
  function nodeEl(node) {
    const d = NODE_TYPES[node.type]; if (!d) return h('div');
    const { ins, outs } = portsOf(node); node.values ||= {};
    const head = h('div.ne-head', { style: { background: CATEGORIES[d.cat] } }, h('span.grow', d.label), iconBtn('x', 'Delete block', (e) => { e.stopPropagation(); removeNode(node.id); }, { size: 'sm' }));
    const body = h('div.ne-body');
    for (const f of d.fields || []) {
      let input;
      if (f.type === 'select' || f.type === 'action' || f.type === 'clip') {
        // An action list holds the game's own actions too (Scene settings ▸ Controls), so a block can use "Use" or "Dash"; a clip list, the model's own animations.
        const own = f.type === 'clip' ? clips() : [];
        let opts = f.type === 'action' ? actions().map((a) => ({ value: a.id, label: a.label })) : own.length ? own : f.options || [];
        if (f.type === 'action' && !opts.length) opts = f.options || [];
        const cur = node.values[f.id] ?? f.default;
        if (cur && !opts.some((o) => (o.value ?? o) === cur)) opts = [...opts, { value: cur, label: cur }]; // an action that was removed since
        input = h('select', { onchange: () => { node.values[f.id] = input.value; emit(); } }, opts.map((o) => typeof o === 'object' ? h('option', { value: o.value }, o.label) : h('option', { value: o }, o)));
        input.value = cur;
      }
      else if (f.type === 'number') input = h('input', { type: 'number', value: node.values[f.id] ?? f.default, step: 'any', onchange: () => { node.values[f.id] = Number(input.value); emit(); } });
      else if (f.type === 'color') input = h('input', { type: 'color', value: node.values[f.id] ?? f.default, oninput: () => { node.values[f.id] = input.value; emit(); } });
      else input = h('input', { type: 'text', value: node.values[f.id] ?? f.default, placeholder: f.placeholder || '', onchange: () => { node.values[f.id] = input.value; emit(); } });
      input.addEventListener('pointerdown', (e) => e.stopPropagation()); input.addEventListener('keydown', (e) => e.stopPropagation());
      body.append(h('div.ne-row', input));
    }
    const execIn = ins.find((p) => isExec(p)), execNext = outs.find((p) => isExec(p) && p.id === 'next');
    const portEl = (p, dir) => {
      const el2 = h('span', { class: `ne-port ${dir}` + (isExec(p) ? ' exec' : ''), style: isExec(p) ? {} : { background: KIND_COLOR[p.kind] || '#9aa1ab' }, dataset: { node: node.id, port: p.id, dir, kind: p.kind } });
      if (dir === 'out') el2.addEventListener('pointerdown', (e) => { e.stopPropagation(); startLink(e, node.id, p.id); });
      else el2.addEventListener('pointerdown', (e) => { e.stopPropagation(); const i = graph.links.findIndex((l) => l.to[0] === node.id && l.to[1] === p.id); if (i >= 0) { const [old] = graph.links.splice(i, 1); render(); emit(); startLink(e, old.from[0], old.from[1]); } });
      return el2;
    };
    if (execIn || execNext) body.append(h('div.ne-row.flow', execIn ? portEl(execIn, 'in') : h('span'), h('span', execNext && !execIn ? 'then' : ''), execNext ? portEl(execNext, 'out') : h('span')));
    for (const p of ins) {
      if (p === execIn) continue;
      const linked = graph.links.some((l) => l.to[0] === node.id && l.to[1] === p.id);
      const port = h('span', { class: 'ne-port in' + (isExec(p) ? ' exec' : ''), style: isExec(p) ? {} : { background: KIND_COLOR[p.kind] || '#9aa1ab' }, dataset: { node: node.id, port: p.id, dir: 'in', kind: p.kind } });
      port.addEventListener('pointerdown', (e) => { e.stopPropagation(); const i = graph.links.findIndex((l) => l.to[0] === node.id && l.to[1] === p.id); if (i >= 0) { const [old] = graph.links.splice(i, 1); render(); emit(); startLink(e, old.from[0], old.from[1]); } });
      let editor = null;
      if (!isExec(p) && !linked && (p.kind === 'number' || p.kind === 'text' || p.kind === 'any')) {
        editor = h('input', { type: p.kind === 'number' ? 'number' : 'text', step: 'any', value: node.values[p.id] ?? p.default ?? '', onchange: () => { node.values[p.id] = p.kind === 'number' ? Number(editor.value) : editor.value; emit(); } });
        editor.addEventListener('pointerdown', (e) => e.stopPropagation()); editor.addEventListener('keydown', (e) => e.stopPropagation());
      }
      body.append(h('div.ne-row', port, h('span', p.label || (isExec(p) ? '' : p.id)), editor));
    }
    for (const p of outs) {
      if (p === execNext) continue;
      const port = h('span', { class: 'ne-port out' + (isExec(p) ? ' exec' : ''), style: isExec(p) ? {} : { background: KIND_COLOR[p.kind] || '#9aa1ab' }, dataset: { node: node.id, port: p.id, dir: 'out', kind: p.kind } });
      port.addEventListener('pointerdown', (e) => { e.stopPropagation(); startLink(e, node.id, p.id); });
      body.append(h('div.ne-row.out', h('span', p.label || ''), port));
    }
    const el = h('div', { class: 'ne-node' + (sel === node.id ? ' sel' : ''), style: { left: node.x + 'px', top: node.y + 'px' } }, head, body);
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('input,select,.ne-port')) return; e.stopPropagation(); sel = node.id; markSel(); root.focus({ preventScroll: true }); });
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return; e.stopPropagation(); sel = node.id; markSel(); root.focus({ preventScroll: true });
      const sx = e.clientX, sy = e.clientY, ox = node.x, oy = node.y; head.setPointerCapture(e.pointerId);
      const mv = (ev) => { node.x = Math.round(ox + (ev.clientX - sx) / view.z); node.y = Math.round(oy + (ev.clientY - sy) / view.z); el.style.left = node.x + 'px'; el.style.top = node.y + 'px'; drawLinks(); };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); if (node.x !== ox || node.y !== oy) onChange?.(graph); };
      head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up);
    });
    nodeEls.set(node.id, el); return el;
  }
  function portPos(nodeId, portId, dir) {
    const el = nodeEls.get(nodeId)?.querySelector(`.ne-port[data-port="${portId}"][data-dir="${dir}"]`); if (!el) return null;
    const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    return { x: (r.left + r.width / 2 - c.left) / view.z, y: (r.top + r.height / 2 - c.top) / view.z };
  }
  const curve = (a, b) => { const dx = Math.max(40, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`; };
  let temp = null;
  function drawLinks() {
    while (svg.firstChild) svg.firstChild.remove();
    for (const l of graph.links) {
      const a = portPos(l.from[0], l.from[1], 'out'), b = portPos(l.to[0], l.to[1], 'in'); if (!a || !b) continue;
      const fromNode = graph.nodes.find((n) => n.id === l.from[0]); const port = portsOf(fromNode).outs.find((p) => p.id === l.from[1]);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', curve(a, b));
      if (isExec(port)) path.classList.add('exec'); else path.setAttribute('stroke', KIND_COLOR[port?.kind] || '#9aa1ab');
      svg.append(path);
    }
    if (temp) { const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', curve(temp.a, temp.b)); path.setAttribute('stroke', '#8ab4ff'); path.setAttribute('stroke-dasharray', '6 4'); svg.append(path); }
  }
  function startLink(e, nodeId, portId) {
    const a = portPos(nodeId, portId, 'out'); if (!a) return; const fromNode = graph.nodes.find((n) => n.id === nodeId); const fromPort = portsOf(fromNode).outs.find((p) => p.id === portId);
    temp = { a, b: a }; root.setPointerCapture(e.pointerId);
    const mv = (ev) => { const c = canvas.getBoundingClientRect(); temp.b = { x: (ev.clientX - c.left) / view.z, y: (ev.clientY - c.top) / view.z }; drawLinks(); };
    const up = (ev) => {
      root.removeEventListener('pointermove', mv); root.removeEventListener('pointerup', up); temp = null;
      const target = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList?.contains('ne-port') && x.dataset.dir === 'in');
      if (target && target.dataset.node !== nodeId) {
        const toPort = portsOf(graph.nodes.find((n) => n.id === target.dataset.node)).ins.find((p) => p.id === target.dataset.port);
        if (isExec(fromPort) !== isExec(toPort)) { toast(isExec(fromPort) ? 'White arrows connect to white arrows (the order things happen).' : 'Colored dots connect to colored dots (values).', { kind: 'warn', ms: 2600 }); }
        else {
          // An input takes one link; exec outputs may fan out to one next block.
          graph.links = graph.links.filter((l) => !(l.to[0] === target.dataset.node && l.to[1] === target.dataset.port));
          if (isExec(fromPort)) graph.links = graph.links.filter((l) => !(l.from[0] === nodeId && l.from[1] === portId));
          graph.links.push({ from: [nodeId, portId], to: [target.dataset.node, target.dataset.port] }); render(); emit(); return;
        }
      } else if (!target) {
        // Dropped on empty space: offer blocks that fit, connected automatically.
        const at = screenToGraph({ x: ev.clientX, y: ev.clientY });
        const fits = Object.entries(NODE_TYPES).filter(([, d]) => (d.ins || []).some((p) => isExec(p) === isExec(fromPort)));
        const byCat = {}; for (const [type, d] of fits) (byCat[d.cat] ||= []).push([type, d]);
        contextMenu(ev, Object.entries(byCat).map(([cat, list]) => ({ label: cat, submenu: list.map(([type, d]) => ({ label: d.label, onClick: () => { const nd = newNode(type, at.x, at.y - 20); graph.nodes.push(nd); const inPort = d.ins.find((p) => isExec(p) === isExec(fromPort)); if (isExec(fromPort)) graph.links = graph.links.filter((l) => !(l.from[0] === nodeId && l.from[1] === portId)); graph.links.push({ from: [nodeId, portId], to: [nd.id, inPort.id] }); sel = nd.id; render(); emit(); } })), subWidth: 230 })), { minWidth: 180 });
      }
      drawLinks();
    };
    root.addEventListener('pointermove', mv); root.addEventListener('pointerup', up);
  }
  function renderStatus() { const c = compileGraph(graph); status.textContent = graph.nodes.length ? (c.warnings.length ? '⚠ ' + c.warnings.join(' · ') : c.empty ? 'Add an event block (red) to make things happen.' : `${graph.nodes.length} blocks · ready`) : ''; }
  function fit() {
    if (!graph.nodes.length) { view = { x: 40, y: 30, z: 1 }; apply(); return; }
    const xs = graph.nodes.map((n) => n.x), ys = graph.nodes.map((n) => n.y); const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs) + 220, maxY = Math.max(...ys) + 160;
    const r = root.getBoundingClientRect(); const z = clamp(Math.min(r.width / (maxX - minX + 80), r.height / (maxY - minY + 80)), 0.7, 1.1);
    // Readable zoom first; if everything does not fit, start at the top-left (the events) and let people pan.
    const fitsW = (maxX - minX) * z + 80 <= r.width, fitsH = (maxY - minY) * z + 80 <= r.height;
    view = { z, x: fitsW ? (r.width - (maxX - minX) * z) / 2 - minX * z : 40 - minX * z, y: fitsH ? (r.height - (maxY - minY) * z) / 2 - minY * z : 50 - minY * z }; apply(); requestAnimationFrame(drawLinks);
  }
  function showCode() { const c = compileGraph(graph); modal({ title: 'Code made from these blocks', width: 640, body: h('div.stack', h('div.small.muted', 'This is the JavaScript the game runs. You can copy it into a typed script to keep going in code.'), h('pre', { style: 'max-height:420px;overflow:auto;background:var(--bg-3);padding:12px;border-radius:8px;font:12px/1.5 var(--mono);white-space:pre-wrap' }, c.code)), actions: [{ label: 'Copy', onClick: () => { navigator.clipboard?.writeText(c.code); toast('Copied', { ms: 1000 }); return false; } }, { label: 'Close', primary: true }] }); }

  apply();
  return {
    el: root,
    load(g) { graph = g || { nodes: [], links: [] }; graph.nodes ||= []; graph.links ||= []; sel = null; render(); requestAnimationFrame(() => fit()); },
    get graph() { return graph; }, fit, redraw: () => requestAnimationFrame(drawLinks),
  };
}
