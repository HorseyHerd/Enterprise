// Rigging in the 3D editor: the joint tool, picking joints for IK handles, rigging menus, shelf buttons, the
// attribute panels of joints, controls, IK handles, skins, blend shapes, constraints and driven keys, and the
// bind skin and driven key dialogs. The work itself is done by rig-ops.js.
import * as THREE from 'three';
import { h, injectCSS } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, toast, slider, toggle, num, modal, segmented, colorInput, ask, dropdown } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import { recordMatrix } from './build.js';
import * as A from './anim.js';
import * as R from './rig.js';
import { createRigOps } from './rig-ops.js';

const CSS = `
.rg-row{display:flex;align-items:center;gap:6px;min-height:28px}
.rg-row .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rg-shape{display:grid;grid-template-columns:minmax(60px,1fr) 1.4fr auto auto;align-items:center;gap:6px;padding:2px 0}
.rg-shape .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:text}
.rg-shape input[type=range]{width:100%}
.rg-shape .val{font-variant-numeric:tabular-nums;font-size:11px;color:var(--text-3);min-width:30px;text-align:right}
.rg-cons{border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin:4px 0;display:flex;flex-direction:column;gap:4px}
.rg-cons .tg{display:flex;align-items:center;gap:6px;font-size:12px}
.rg-cons .tg .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rg-chain{font-size:12px;color:var(--text-3);display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.rg-chain b{color:var(--text)}
.rg-dlg{display:flex;flex-direction:column;gap:10px}
.rg-dlg .grid{display:grid;grid-template-columns:110px 1fr;gap:8px;align-items:center}
.rg-dlg .keys{max-height:150px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:4px 8px;font-size:12px}
.rg-dlg .keys div{display:flex;justify-content:space-between;gap:10px;padding:2px 0;font-variant-numeric:tabular-nums}
`;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const isJoint = (r) => r?.type === 'joint';
const CH_LABEL = { position: 'Position', rotation: 'Turn', scale: 'Size', visible: 'Visible' };
const AXES = ['X', 'Y', 'Z'];

export function createRigTools(E, { settings } = {}) {
  injectCSS('rig-ui', CSS);
  const vp = E.vp; const canvas = vp.renderer.domElement; const ops = createRigOps(E);
  // How the rig shows in the views (remembered)
  const SHOW_KEY = '3d.rigShow'; let saved = {}; try { saved = settings?.get?.(SHOW_KEY, {}) || {}; } catch { saved = {}; }
  vp.rigShow = { on: true, joints: true, controls: true, handles: true, jointSize: 1, ...saved };
  const setShow = (patch) => { Object.assign(vp.rigShow, patch); try { settings?.set?.(SHOW_KEY, { ...vp.rigShow }); } catch { /* not saved */ } vp.request(); };
  const CONS_KEY = '3d.rigKeepOffset'; let keepOffset = true; try { keepOffset = settings?.get?.(CONS_KEY, true) !== false; } catch { keepOffset = true; }
  // A blend shape follows its target shape while the target exists
  bus.on('scene:changed', () => { if (E.doc && ops.followTargets()) vp.sync(E.doc); });
  const sel = () => E.selIds(); const order = () => E.selOrder();
  const done = (res, msg) => { if (res?.error) { toast(res.error, { ms: 3200 }); return false; } if (msg) toast(typeof msg === 'function' ? msg(res) : msg, { ms: 2400 }); return true; };
  function rayAt(e) { const rect = canvas.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); const r = new THREE.Raycaster(); r.setFromCamera(p, vp.camera); r.params.Line.threshold = Math.max(0.01, vp.camera.position.distanceTo(vp.orbit?.target || new THREE.Vector3()) * 0.012); return r; }
  const jointPos = (id) => ops.livePos(id) || new THREE.Vector3().setFromMatrixPosition(recordMatrix(E.rec(id), ops.byId()));

  /* ================= Joint tool: click to place joints ================= */
  const ov = new THREE.Group(); ov.name = 'joint-tool';
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x9be15d, depthTest: false, transparent: true, opacity: 0.9 });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), dotMat); dot.renderOrder = 999;
  const lineG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]); const line = new THREE.Line(lineG, new THREE.LineDashedMaterial({ color: 0x9be15d, dashSize: 0.05, gapSize: 0.04, depthTest: false, transparent: true })); line.renderOrder = 999;
  ov.add(dot, line);
  let jt = null; let barEl = null;
  function startJoints() {
    if (E.tool && E.tool !== jointApi) E.tool.exit();
    const s = E.selected; jt = { last: isJoint(s) ? s.id : null, made: [], count: 0 };
    vp.helpers.add(ov); ov.visible = false; vp.tool = jointHooks; E.setTool(jointApi); vp.select(null); vp.gizmo.detach(); canvas.style.cursor = 'crosshair';
    E.hint('Click to place joints · Clicking a shape puts the joint inside it · Click a joint to branch from it · Enter or right-click to finish · Backspace takes one back · Esc to stop');
    bar(); E.refreshPanel();
  }
  /** Where a click puts a joint: inside the shape under the pointer (halfway through it), else on the plane facing the view. */
  function spot(e) {
    const ray = rayAt(e); const meshes = []; for (const o of vp.objects.values()) if (o.isMesh && o.visible && !o.userData.rigKind) meshes.push(o);
    const hits = ray.intersectObjects(meshes, false);
    if (hits.length) {
      const first = hits[0]; const o = first.object; const dir = ray.ray.direction.clone(); const sph = (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere)).clone().applyMatrix4(o.matrixWorld);
      const back = new THREE.Raycaster(first.point.clone().addScaledVector(dir, sph.radius * 2 + 0.01), dir.clone().negate()); const out = back.intersectObject(o, false).filter((x) => x.point.distanceTo(first.point) > 1e-4);
      if (out.length) return first.point.clone().lerp(out[out.length - 1].point, 0.5); // the nearest way out after the way in
      return first.point.clone();
    }
    const through = jt?.last ? jointPos(jt.last) : (vp.orbit?.target?.clone() || new THREE.Vector3());
    const n = vp.camera.getWorldDirection(new THREE.Vector3()); const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, through), p)) return null;
    if (vp.snap && !e.altKey) p.set(Math.round(p.x * 4) / 4, Math.round(p.y * 4) / 4, Math.round(p.z * 4) / 4);
    return p;
  }
  function place(p) {
    const res = ops.addChain([p.toArray().map(r4)], { parent: jt.last, merge: jt.count > 0, label: 'Draw joints' });
    if (res.error) return toast(res.error);
    jt.last = res.ids[0]; jt.made.push(res.ids[0]); jt.count++; bar(); E.refreshPanel();
  }
  function takeBack() {
    if (!jt?.made.length) return; const id = jt.made.pop(); const r = E.rec(id); jt.last = r?.parent && isJoint(E.rec(r.parent)) ? r.parent : null;
    E.edit('Draw joints', () => { E.doc.objects = E.doc.objects.filter((o) => o.id !== id); for (const o of E.doc.objects) if (o.parent === id) o.parent = r.parent; }, { merge: true }); bar(); E.refreshPanel();
  }
  function finishJoints() {
    if (!jt) return; const made = jt.made; jt = null; leave();
    if (made.length) { E.select(made[made.length - 1]); toast(`${made.length} joint${made.length === 1 ? '' : 's'} placed. Bind a shape to them in Skin ▸ Bind skin.`, { ms: 2600 }); }
  }
  function leave() { vp.helpers.remove(ov); barEl?.remove(); barEl = null; canvas.style.cursor = ''; vp.tool = null; E.setTool(null); E.hint(null); E.refreshPanel(); vp.request(); }
  function bar() {
    const old = barEl; if (!jt) return;
    barEl = h('div.em-bar.cm-bar', h('span.em-title', 'Draw joints'), h('span.small.muted', jt.last ? `from ${E.rec(jt.last)?.name || 'joint'}` : 'starts a new skeleton'), h('div.sep'),
      iconBtn('undo-2', 'Take the last joint back (Backspace)', takeBack, { size: 'sm' }), iconBtn('git-branch', 'Start a new skeleton (the next click is a new top joint)', () => { jt.last = null; bar(); }, { size: 'sm' }), h('div.sep'),
      button({ icon: 'check', label: 'Done', title: 'Finish (Enter)', size: 'sm', variant: 'primary', onClick: finishJoints }));
    if (old) old.replaceWith(barEl); else vp.container.append(barEl);
  }
  const jointHooks = {
    ownsGizmo: true,
    capture(e) {
      if (e.button !== 0 || !jt) return false;
      const hit = vp.rigDisplay?.pick(rayAt(e)); if (hit && isJoint(E.rec(hit))) { jt.last = hit; bar(); vp.request(); return true; } // branch from this joint
      const p = spot(e); if (p) place(p); return true;
    },
    dbl() { finishJoints(); },
    context(e) { e.preventDefault?.(); finishJoints(); },
    hover(e) {
      if (!jt) return; const hit = vp.rigDisplay?.pick(rayAt(e)); canvas.style.cursor = hit && isJoint(E.rec(hit)) ? 'pointer' : 'crosshair';
      const p = hit ? null : spot(e); ov.visible = !!p; if (p) { const s = vp.camera.position.distanceTo(p) * 0.008; dot.scale.setScalar(s); dot.position.copy(p); const a = jt.last ? jointPos(jt.last) : p; lineG.setFromPoints([a, p]); line.computeLineDistances(); line.visible = !!jt.last; }
      vp.request();
    },
  };
  const jointApi = {
    name: 'joints', get active() { return !!jt; }, get id() { return null; }, tool: jointHooks, timelineKeys: false,
    exit: () => finishJoints(), refresh() {},
    key(e) {
      if (!jt) return false; const go = (fn) => { e.preventDefault(); fn(); return true; };
      if (e.key === 'Enter' || e.key === 'Escape') return go(finishJoints);
      if (e.key === 'Backspace' || e.key === 'Delete') return go(takeBack);
      return false;
    },
    inspector() {
      const s = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', h('span.grow', title)), ...kids);
      return [s(h('span.row', icon('git-commit-horizontal', 14), ' Drawing joints'), h('div.small.muted', 'Click in the view to place a joint; each new joint hangs from the one before. Click on a shape to put the joint in the middle of it, as bones are. Click an existing joint to start a branch from it (fingers, a second leg).'),
        h('div.small.muted', `${jt?.made.length || 0} placed so far.`), h('div.row.wrap', button({ icon: 'check', label: 'Done', size: 'sm', variant: 'primary', onClick: finishJoints }), button({ icon: 'undo-2', label: 'Take one back', size: 'sm', onClick: takeBack })))];
    },
  };

  /* ================= IK handles: pick the joints ================= */
  let ikPick = null;
  function ikHandle() {
    const o = order().filter((x) => isJoint(E.rec(x)));
    if (o.length >= 2) return done(ops.addIK(o[0], o[o.length - 1]), (r) => `IK handle added${r.pole ? ' with a pole control' : ''}. Move the handle and the chain follows.`) && selectLast();
    if (o.length === 1) { const end = E.rec(o[0]); const mid = E.rec(end.parent); const start = isJoint(mid) && isJoint(E.rec(mid.parent)) ? mid.parent : isJoint(mid) ? mid.id : null; if (start) return done(ops.addIK(start, end.id), 'IK handle added from two joints up. Move the handle and the chain follows.') && selectLast(); }
    ikPick = { start: null }; E.hint('Click the joint where the chain starts (a hip or shoulder), then the joint where it ends (an ankle or wrist) · Esc to stop');
    vp.tool = ikHooks; E.setTool(ikApi); vp.select(null); vp.gizmo.detach(); canvas.style.cursor = 'pointer'; return true;
  }
  const selectLast = () => { const h2 = E.doc.objects.filter((r) => r.type === 'ik').pop(); if (h2) E.select(h2.id); return true; };
  const stopIK = () => { ikPick = null; vp.tool = null; E.setTool(null); E.hint(null); canvas.style.cursor = ''; E.refreshPanel(); };
  const ikHooks = { ownsGizmo: true,
    capture(e) { if (e.button !== 0 || !ikPick) return false; const id = vp.rigDisplay?.pick(rayAt(e)); if (!isJoint(E.rec(id))) { toast('Click a joint.', { ms: 1400 }); return true; }
      if (!ikPick.start) { ikPick.start = id; vp.select(id); E.hint(`Now click the joint where the chain ends (below ${E.rec(id).name}) · Esc to stop`); return true; }
      const start = ikPick.start; stopIK(); if (done(ops.addIK(start, id), 'IK handle added. Move the handle and the chain follows.')) selectLast(); return true; },
    context(e) { e.preventDefault?.(); stopIK(); }, hover(e) { const id = vp.rigDisplay?.pick(rayAt(e)); canvas.style.cursor = isJoint(E.rec(id)) ? 'pointer' : 'not-allowed'; } };
  const ikApi = { name: 'ik', get active() { return !!ikPick; }, get id() { return null; }, tool: ikHooks, timelineKeys: false, exit: stopIK, refresh() {}, key(e) { if (e.key === 'Escape') { e.preventDefault(); stopIK(); return true; } return false; } };

  /* ================= Actions ================= */
  const meshesSel = () => sel().filter((x) => E.rec(x)?.type === 'mesh');
  const jointsSel = () => sel().filter((x) => isJoint(E.rec(x)));
  function bindNow(opts = {}) { const m = meshesSel(); const res = ops.bindSkin(m, jointsSel(), opts); if (done(res, (r) => `Bound ${r.shapes.length > 1 ? r.shapes.length + ' shapes' : r.shapes[0].name} to ${r.joints} joints. Turn a joint to see it bend; paint the weights to fine-tune.`)) E.select(res.shapes[0].id); return res; }
  function bindDialog() {
    const o = { maxInfluences: 4, smooth: 3 }; const m = meshesSel(), j = ops.jointsFor(jointsSel());
    const body = h('div.rg-dlg', h('div.small.muted', m.length ? `Shapes: ${m.map((x) => E.rec(x).name).join(', ')}` : 'Select the shapes to bind first.'), h('div.small.muted', j ? `Joints: ${j.length} (${j[0].name}${j.length > 1 ? ' and below' : ''})` : 'Select the top joint of the skeleton too.'),
      slider({ label: 'Joints each point can follow', min: 1, max: 4, step: 1, value: o.maxInfluences, onInput: (v) => { o.maxInfluences = v; } }).el,
      slider({ label: 'Smoothness of the bends', min: 0, max: 10, step: 1, value: o.smooth, onInput: (v) => { o.smooth = v; } }).el,
      h('div.small.muted', 'Each point follows the bones nearest to it. Shapes made with Mirror, Repeat, Thickness or Merge get those made permanent first, so their points stay the same.'));
    const dlg = modal({ title: 'Bind skin', icon: 'link-2', body, width: 440, actions: [{ label: 'Cancel' }, { label: 'Bind', primary: true, onClick: () => { dlg.close(); bindNow(o); } }] });
  }
  function constrainSel(type) {
    const o = order(); if (o.length < 2) return toast('Select the target first, then the object that should follow it (Shift+click).', { ms: 3000 });
    const driven = o[o.length - 1]; const targets = o.slice(0, -1);
    done(ops.constrain(type, targets, driven, { keepOffset: type === 'aim' ? false : keepOffset }), (r) => `${E.rec(driven).name} now follows ${r.follows.join(' and ')} (${ops.CONS[type].toLowerCase()}).`);
  }
  function blendFromSel() { const o = order(); if (o.length < 2) return toast('Select the target shapes first, then the base shape last.', { ms: 3000 }); const base = o[o.length - 1]; if (done(ops.addBlendShapes(base, o.slice(0, -1)), (r) => `Added ${r.shapes.length} blend shape${r.shapes.length === 1 ? '' : 's'}: ${r.shapes.join(', ')}. The targets are hidden; edit them and the shapes follow.`)) E.select(base); }
  async function sculptShape() { const r = E.selected; if (r?.type !== 'mesh') return toast('Select a shape first.'); const name = await ask({ title: 'New blend shape', label: 'Name', value: 'Smile' }); if (!name) return; const res = ops.sculptTarget(r.id, name.trim() || 'Shape'); if (done(res, 'A copy is beside it. Edit or sculpt the copy: the blend shape follows.')) E.select(res.target); }
  const selectSkeleton = () => { const j = jointsSel(); if (!j.length) return toast('Select a joint first.'); const root = ops.rootOf(j[0]); E.setSelection(ops.jointTree(root.id).map((r) => r.id), root.id); };

  /* ================= Set driven key dialog ================= */
  function drivenDialog() {
    const objs = () => E.doc.objects.filter((r) => r.type !== 'camera' || true);
    const chans = (r) => (r ? A.channelsFor(r).filter((c) => ['vec3', 'number', 'bool'].includes(A.CHANNELS[c].type)).flatMap((c) => (A.CHANNELS[c].type === 'vec3' ? [0, 1, 2].map((k) => ({ value: c + ':' + k, label: (CH_LABEL[c] || A.CHANNELS[c].label) + ' ' + AXES[k] })) : [{ value: c + ':0', label: A.CHANNELS[c].label }])) : []);
    const o = order(); const st = { driver: o.length >= 2 ? o[0] : null, driven: o[o.length - 1] || null, dch: 'rotation:2', vch: 'position:1' };
    const dSel = select({ options: [], onChange: (v) => { st.driver = v; fill(); } }), vSel = select({ options: [], onChange: (v) => { st.driven = v; fill(); } }), dc = select({ options: [], onChange: (v) => { st.dch = v; paint(); } }), vc = select({ options: [], onChange: (v) => { st.vch = v; paint(); } });
    const keysEl = h('div.keys'); const now = h('div.small.muted');
    function fill() {
      const list = objs().map((r) => ({ value: r.id, label: r.name })); dSel.setOptions([{ value: '', label: 'Choose…' }, ...list], st.driver || ''); vSel.setOptions([{ value: '', label: 'Choose…' }, ...list], st.driven || '');
      const dcs = chans(E.rec(st.driver)), vcs = chans(E.rec(st.driven)); if (!dcs.some((x) => x.value === st.dch)) st.dch = dcs[0]?.value; if (!vcs.some((x) => x.value === st.vch)) st.vch = vcs[0]?.value;
      dc.setOptions(dcs, st.dch); vc.setOptions(vcs, st.vch); paint();
    }
    const split = (v) => { const [ch, c] = String(v || '').split(':'); return { ch, c: +c || 0 }; };
    function paint() {
      const d = E.rec(st.driven); const a = split(st.dch), b = split(st.vch); keysEl.replaceChildren();
      const e = d?.drv?.find((q) => q.ch === b.ch && (q.c || 0) === b.c && q.src.id === st.driver && q.src.ch === a.ch && (q.src.c || 0) === a.c);
      if (!e?.keys?.length) keysEl.append(h('div.muted', 'No driven keys yet. Set the driver, pose the driven object, then press Key.'));
      else for (const [x, y] of e.keys) keysEl.append(h('div', h('span', `${E.rec(st.driver)?.name || ''} ${r4(x)}`), h('span', `→ ${r4(y)}`)));
      const dv = E.rec(st.driver), vv = d; const val = (r, s) => { if (!r || !A.CHANNELS[s.ch]) return '—'; const v = A.CHANNELS[s.ch].get(r); return r4(Array.isArray(v) ? v[s.c] : +v); };
      now.textContent = `Now: driver ${val(dv, a)} → driven ${val(vv, b)}`;
      vp.drivenPaused = st.driven || null; // while this is open, the driven object can be posed by hand
    }
    const body = h('div.rg-dlg', h('div.small.muted', 'A driven key links two values: when the driver (say, a control turning) has one value, the driven object (a finger bending, a blend shape) has another. Set a few pairs; in between, it follows smoothly.'),
      h('div.grid', h('span', 'Driver'), dSel, h('span', 'Its value'), dc, h('span', 'Driven'), vSel, h('span', 'Its value'), vc), now, keysEl);
    fill();
    const dlg = modal({ title: 'Driven keys', icon: 'link', body, width: 480, onClose: () => { vp.drivenPaused = null; vp.sync(E.doc); },
      actions: [{ label: 'Remove these keys', onClick: () => { const d = E.rec(st.driven); const a = split(st.dch), b = split(st.vch); const i = d?.drv?.findIndex((q) => q.ch === b.ch && (q.c || 0) === b.c && q.src.id === st.driver && q.src.ch === a.ch && (q.src.c || 0) === a.c); if (i >= 0) ops.removeDriven(st.driven, i); paint(); return false; } },
        { label: 'Close' }, { label: 'Key', icon: 'diamond', primary: true, onClick: () => { const a = split(st.dch), b = split(st.vch); const r = ops.setDrivenKey(st.driven, b.ch, b.c, { id: st.driver, ch: a.ch, c: a.c }); done(r); paint(); return false; } }] });
    const unwatch = bus.on?.('scene:changed', () => { if (dlg.el.isConnected) paint(); else unwatch?.(); });
  }

  /* ================= Menus and shelf ================= */
  const skeletonItems = () => Object.entries(R.SKELETONS).map(([k, s]) => ({ label: s.label, icon: s.icon, hint: E.selected?.type === 'mesh' ? 'fitted to the selected shape' : s.desc, onClick: () => { const fit = E.selected?.type === 'mesh' ? E.selected.id : null; const r = ops.addSkeleton(k, fit); if (done(r, `${s.label} skeleton added (${r.joints} joints).`)) E.select(r.root); } }));
  const controlShapes = () => Object.entries(R.CONTROL_SHAPES).map(([k, s]) => ({ label: s.label, icon: s.icon, onClick: () => { const at = jointsSel()[0] ? jointPos(jointsSel()[0]).toArray() : null; const r = ops.addControl(k, at); if (r.id) E.select(r.id); } }));
  function menus() {
    const cur = () => ({ r: E.selected, show: vp.rigShow }); // read when a menu opens, not when the menu bar was made
    return [
      { label: 'Skeleton', items: () => { const { r, show } = cur(); void r; void show; return [{ label: 'Draw joints', icon: 'git-commit-horizontal', hint: 'click to place', onClick: startJoints }, { label: 'Ready-made skeleton', icon: 'person-standing', submenu: skeletonItems() }, '-',
        { label: 'Orient joints along their bones', icon: 'compass', disabled: !jointsSel().length, onClick: () => done(ops.orientJoints(jointsSel()), (x) => `${x.oriented} joints point down their bones.`) },
        { label: 'Mirror joints to the other side', icon: 'flip-horizontal-2', disabled: jointsSel().length !== 1, onClick: () => { const x = ops.mirrorJoints(jointsSel()[0]); if (done(x, `Mirrored ${x.joints} joints.`)) E.select(x.root); } },
        { label: 'Select the whole skeleton', icon: 'git-fork', disabled: !jointsSel().length, onClick: selectSkeleton }, '-',
        { header: 'Show' }, { label: 'Joints', checked: show.joints !== false, onClick: () => setShow({ joints: show.joints === false }) }, { label: 'Controls', checked: show.controls !== false, onClick: () => setShow({ controls: show.controls === false }) },
        { label: 'IK handles', checked: show.handles !== false, onClick: () => setShow({ handles: show.handles === false }) },
        { label: 'Joint size', submenu: [0.5, 1, 1.5, 2, 3].map((v) => ({ label: v === 1 ? 'Normal' : `×${v}`, checked: (show.jointSize || 1) === v, onClick: () => setShow({ jointSize: v }) })) }]; } },
      { label: 'Skin', items: () => { const { r, show } = cur(); void r; void show; return [{ label: 'Bind skin', icon: 'link-2', hint: 'shapes + top joint', onClick: () => bindNow() }, { label: 'Bind skin options…', onClick: bindDialog }, '-',
        { label: 'Paint skin weights', icon: 'paintbrush', disabled: !r?.skin, onClick: () => E.rig.paint?.enter(r.id) }, { label: 'Smooth skin weights', icon: 'waves', disabled: !r?.skin, onClick: () => done(ops.smoothSkin(r.id, 2), 'Weights smoothed.') }, '-',
        { label: 'Go to bind pose', icon: 'rotate-ccw', disabled: !E.doc?.objects.some((x) => x.skin), onClick: () => done(ops.bindPose(meshesSel().filter((x) => E.rec(x).skin)), 'Joints are back in the bind pose.') },
        { label: 'Detach skin', icon: 'unlink', disabled: !r?.skin, danger: true, onClick: () => done(ops.unbindSkin(meshesSel()), 'Skin detached: the shape no longer follows the joints.') }]; } },
      { label: 'Deform', items: () => { const { r, show } = cur(); void r; void show; return [{ header: 'Blend shapes' }, { label: 'Add blend shapes from the selection', icon: 'smile', hint: 'targets, then base', onClick: blendFromSel }, { label: 'New blend shape to sculpt', icon: 'brush', disabled: r?.type !== 'mesh', onClick: sculptShape },
        ...(E.rig.deformItems?.() || [])]; } },
      { label: 'Constrain', items: () => { const { r, show } = cur(); void r; void show; return [...Object.entries(ops.CONS).map(([k, l]) => ({ label: l, icon: { point: 'crosshair', orient: 'rotate-3d', parent: 'link', scale: 'scaling', aim: 'target' }[k], hint: k === 'aim' ? 'points at the target' : k === 'parent' ? 'moves and turns with it' : '', onClick: () => constrainSel(k) })), '-',
        { label: 'Keep the offset', checked: keepOffset, hint: 'stay where it is', onClick: () => { keepOffset = !keepOffset; try { settings?.set?.(CONS_KEY, keepOffset); } catch { /* not saved */ } } },
        { label: 'Remove constraints', icon: 'unlink', disabled: !sel().some((x) => E.rec(x)?.cons?.length), onClick: () => done(ops.removeConstraints(sel()), 'Constraints removed.') }]; } },
      { label: 'Control', items: () => { const { r, show } = cur(); void r; void show; return [{ label: 'IK handle', icon: 'git-commit-horizontal', hint: 'start and end joints', onClick: ikHandle }, { label: 'Controls for the selected joints', icon: 'circle-dot', disabled: !jointsSel().length, onClick: () => done(ops.addFKControls(jointsSel()), (x) => `${x.controls} controls added. Turn them to pose the joints.`) },
        { label: 'Add a control', icon: 'circle', submenu: controlShapes() }, '-', { label: 'Driven keys…', icon: 'link', hint: 'one value drives another', onClick: drivenDialog }]; } },
    ];
  }
  function shelf(item) {
    return [item('rig.joint', 'git-commit-horizontal', 'Draw joints: click to place them (inside shapes, they go in the middle)', startJoints), item('rig.skel', 'person-standing', 'Ready-made skeleton (fitted to the selected shape)', (e) => dropdown(e.currentTarget, skeletonItems(), { minWidth: 230 })),
      item('rig.orient', 'compass', 'Orient the selected joints along their bones', () => done(ops.orientJoints(jointsSel()), (x) => `${x.oriented} joints oriented.`)), item('rig.mirror', 'flip-horizontal-2', 'Mirror the selected joint chain to the other side', () => { const x = ops.mirrorJoints(jointsSel()[0]); if (done(x, `Mirrored ${x.joints} joints.`)) E.select(x.root); }), '-',
      item('rig.bind', 'link-2', 'Bind skin: the selected shapes follow the selected skeleton (right-click for options)', () => bindNow(), { menu: () => [{ label: 'Bind skin options…', onClick: bindDialog }] }), item('rig.paint', 'paintbrush', 'Paint skin weights on the selected shape', () => { const r = E.selected; if (r?.skin) E.rig.paint?.enter(r.id); else toast('Select a bound shape first.'); }),
      item('rig.bindpose', 'rotate-ccw', 'Go to bind pose', () => done(ops.bindPose(), 'Joints are back in the bind pose.')), '-',
      item('rig.ik', 'git-commit-horizontal', 'IK handle: pick the start and end joints', ikHandle), item('rig.ctrl', 'circle-dot', 'Controls for the selected joints', () => done(ops.addFKControls(jointsSel()), (x) => `${x.controls} controls added.`)),
      item('rig.point', 'crosshair', 'Point constraint (target, then follower)', () => constrainSel('point')), item('rig.orientc', 'rotate-3d', 'Orient constraint (target, then follower)', () => constrainSel('orient')), item('rig.parentc', 'link', 'Parent constraint (target, then follower)', () => constrainSel('parent')), item('rig.aim', 'target', 'Aim constraint: points at the target', () => constrainSel('aim')), '-',
      item('rig.blend', 'smile', 'Blend shapes from the selection (targets, then base)', blendFromSel), item('rig.driven', 'link', 'Driven keys: one value drives another', drivenDialog)];
  }

  /* ================= Attribute panels ================= */
  function sections(r, { sec, edit, keyBtn }) {
    const out = [];
    if (r.type === 'joint') out.push(jointSection(r, sec, edit));
    if (r.type === 'control') out.push(controlSection(r, sec, edit));
    if (r.type === 'ik') out.push(ikSection(r, sec, edit));
    if (r.skin) out.push(skinSection(r, sec));
    if (r.type === 'mesh') out.push(shapesSection(r, sec, keyBtn));
    if (r.cons?.length) out.push(consSection(r, sec, edit));
    if (r.drv?.length) out.push(drvSection(r, sec));
    return out;
  }
  function jointSection(r, sec, edit) {
    const kids = E.doc.objects.filter((o) => o.parent === r.id && isJoint(o)); const bound = E.doc.objects.filter((o) => o.skin?.joints?.includes(r.id));
    return sec(h('span.grow', h('span.row', icon('git-commit-horizontal', 14), ' Joint')),
      h('div.small.muted', `${kids.length ? kids.length + ' joint' + (kids.length === 1 ? '' : 's') + ' below it' : 'The end of its chain'}${bound.length ? ' · moves ' + bound.map((x) => x.name).join(', ') : ''}.`),
      slider({ label: 'Size in the view', min: 0.2, max: 4, step: 0.1, value: r.joint?.size || 1, onChange: (v) => edit('Joint size', () => { r.joint = { ...(r.joint || {}), size: v }; }) }).el,
      h('div.row.wrap', button({ icon: 'compass', label: 'Orient', title: 'Point it (and the joints below) down the bones', size: 'sm', onClick: () => done(ops.orientJoints([r.id]), (x) => `${x.oriented} joints oriented.`) }),
        button({ icon: 'flip-horizontal-2', label: 'Mirror', title: 'Copy this chain to the other side', size: 'sm', onClick: () => { const x = ops.mirrorJoints(r.id); if (done(x, `Mirrored ${x.joints} joints.`)) E.select(x.root); } }),
        button({ icon: 'git-fork', label: 'Select skeleton', size: 'sm', onClick: selectSkeleton }), button({ icon: 'git-commit-horizontal', label: 'Draw from here', size: 'sm', onClick: startJoints })));
  }
  function controlSection(r, sec, edit) {
    const c = r.control || {}; const set = (label, patch) => edit(label, () => { r.control = { ...(r.control || {}), ...patch }; });
    return sec(h('span.grow', h('span.row', icon('circle-dot', 14), ' Control')), h('div.small.muted', 'A handle to grab when animating. It never shows in renders or games.'),
      h('div.rg-row', h('span.small.grow', 'Shape'), select({ options: Object.entries(R.CONTROL_SHAPES).map(([k, s]) => ({ value: k, label: s.label })), value: c.shape || 'circle', onChange: (v) => set('Control shape', { shape: v }) })),
      h('div.rg-row', h('span.small.grow', 'Faces along'), segmented({ options: ['x', 'y', 'z'].map((a) => ({ value: a, label: a.toUpperCase() })), value: c.axis || 'y', onChange: (v) => set('Control axis', { axis: v }) })),
      slider({ label: 'Size', min: 0.02, max: 3, step: 0.01, value: c.size || 0.5, onChange: (v) => set('Control size', { size: v }) }).el,
      h('div.rg-row', h('span.small.grow', 'Color'), colorInput({ value: c.color || '#f5c242', onChange: (v) => set('Control color', { color: v }) })));
  }
  function ikSection(r, sec, edit) {
    const ik = r.ik || {}; const chain = R.chainOf(ik, ops.byId()); const set = (label, patch, soft) => edit(label, () => { r.ik = { ...(r.ik || {}), ...patch }; }, soft ? { soft: true, merge: true } : {});
    const poles = E.doc.objects.filter((o) => o.id !== r.id && !chain?.includes(o.id) && o.type !== 'camera' && o.type !== 'light');
    return sec(h('span.grow', h('span.row', icon('git-commit-horizontal', 14), ' IK handle')),
      chain ? h('div.rg-chain', ...chain.flatMap((id, i) => [i ? icon('chevron-right', 11) : null, h('b', E.rec(id)?.name || '?')]).filter(Boolean)) : h('div.small', { style: 'color:var(--danger)' }, 'Its joints are missing.'),
      h('div.small.muted', 'Move the handle and the chain reaches for it. The pole sets which way the middle joint (knee, elbow) points.'),
      h('div.rg-row', h('span.small.grow', 'On'), toggle({ value: ik.on !== false, onChange: (v) => set(v ? 'IK on' : 'IK off', { on: v }) })),
      h('div.rg-row', h('span.small.grow', 'Pole'), select({ options: [{ value: '', label: 'None (keeps its bend)' }, ...poles.map((o) => ({ value: o.id, label: o.name }))], value: ik.poleId || '', onChange: (v) => set('IK pole', { poleId: v || null }) })),
      slider({ label: 'Twist', min: -180, max: 180, step: 1, value: ik.twist || 0, format: (v) => v + '°', onChange: (v) => set('IK twist', { twist: v }) }).el,
      h('div.rg-row', h('span.small.grow', 'The end joint turns with the handle'), toggle({ value: ik.orientEnd !== false, onChange: (v) => set('IK end turn', { orientEnd: v }) })),
      h('div.row.wrap', button({ icon: 'crosshair', label: 'Move to the end joint', size: 'sm', onClick: () => { const p = chain ? jointPos(chain[chain.length - 1]) : null; if (p) edit('Snap IK handle', () => { r.position = p.toArray().map(r4); }); } })));
  }
  function skinSection(r, sec) {
    const s = r.skin; const skipped = R.skippedModifiers((r.modifiers || []).filter((m) => m.enabled !== false));
    return sec(h('span.grow', h('span.row', icon('link-2', 14), ' Skin')),
      h('div.small.muted', `Follows ${s.joints.length} joint${s.joints.length === 1 ? '' : 's'} (${s.joints.slice(0, 3).map((id) => E.rec(id)?.name || 'missing').join(', ')}${s.joints.length > 3 ? '…' : ''}), up to ${s.maxInf || 4} per point.`),
      skipped.length ? h('div.small', { style: 'color:var(--warn)' }, `${skipped.map((m) => m.type).join(', ')} ${skipped.length > 1 ? 'are' : 'is'} left out while the shape has a skin.`) : null,
      h('div.row.wrap', button({ icon: 'paintbrush', label: 'Paint weights', size: 'sm', variant: 'primary', onClick: () => E.rig.paint?.enter(r.id) }), button({ icon: 'waves', label: 'Smooth', size: 'sm', onClick: () => done(ops.smoothSkin(r.id, 2), 'Weights smoothed.') }),
        button({ icon: 'rotate-ccw', label: 'Bind pose', size: 'sm', onClick: () => done(ops.bindPose([r.id]), 'Joints are back in the bind pose.') }), button({ icon: 'refresh-cw', label: 'Bind again', title: 'Work out the weights again, from the pose the joints are in now', size: 'sm', onClick: () => done(ops.bindSkin([r.id], s.joints.filter((id) => E.rec(id)), { maxInfluences: s.maxInf || 4 }), 'Bound again.') }),
        button({ icon: 'unlink', label: 'Detach', size: 'sm', variant: 'ghost', onClick: () => done(ops.unbindSkin([r.id]), 'Skin detached.') })));
  }
  function shapesSection(r, sec, keyBtn) {
    const list = r.shapes || [];
    const rows = list.map((s) => {
      const ch = 'shape:' + s.name; const val = h('span.val', (r.shapeW?.[s.name] ?? 0).toFixed(2));
      const inp = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: r.shapeW?.[s.name] ?? 0 });
      inp.addEventListener('input', () => { val.textContent = (+inp.value).toFixed(2); A.CHANNELS[ch].set(r, +inp.value); const o = vp.objects.get(r.id); const i = o?.morphTargetDictionary?.[s.name]; if (i != null) { o.morphTargetInfluences[i] = +inp.value; vp.request(); } });
      inp.addEventListener('change', () => ops.setShapeWeight(r.id, s.name, +inp.value));
      const nm = h('span.nm', { title: 'Double-click to rename', ondblclick: async () => { const v = await ask({ title: 'Rename blend shape', value: s.name }); if (v && v !== s.name) done(ops.renameBlendShape(r.id, s.name, v)); } }, s.name);
      const more = iconBtn('more-horizontal', 'More', (e) => dropdown(e.currentTarget, [{ label: 'Rename…', icon: 'pencil', onClick: () => nm.ondblclick() }, ...(s.src && E.rec(s.src) ? [{ label: 'Select its target shape', icon: 'mouse-pointer-2', onClick: () => E.select(s.src) }, { label: E.rec(s.src).visible === false ? 'Show the target' : 'Hide the target', icon: 'eye', onClick: () => E.edit('Show target', () => { const t = E.rec(s.src); t.visible = t.visible === false; }) }] : []), '-', { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => done(ops.removeBlendShape(r.id, s.name)) }]), { size: 'sm' });
      return h('div.rg-shape', nm, h('span.row', inp, val), keyBtn ? keyBtn(r, ch) : h('span'), more);
    });
    return sec(h('span.grow', h('span.row', icon('smile', 14), ' Blend shapes')),
      ...(rows.length ? rows : [h('div.small.muted', 'Blend shapes morph the shape into edited copies of itself: smiles, blinks, muscles. Make one to sculpt, or select edited copies, then this shape, and add them.')]),
      h('div.row.wrap', button({ icon: 'brush', label: 'New to sculpt', size: 'sm', onClick: sculptShape }), button({ icon: 'plus', label: 'From selection', title: 'Select the targets, then this shape last', size: 'sm', onClick: blendFromSel })));
  }
  function consSection(r, sec, edit) {
    const rows = r.cons.map((c, ci) => h('div.rg-cons', h('div.rg-row', h('b.small.grow', `${ops.CONS[c.type] || c.type} constraint`), toggle({ value: c.on !== false, title: 'On', onChange: (v) => edit('Constraint on', () => { r.cons[ci] = { ...c, on: v }; }) }), iconBtn('trash-2', 'Remove', () => edit('Remove constraint', () => { r.cons.splice(ci, 1); if (!r.cons.length) delete r.cons; }), { size: 'sm' })),
      ...c.targets.map((t, ti) => h('div.tg', icon('corner-down-right', 12), h('span.grow', E.rec(t.id)?.name || 'missing'), c.targets.length > 1 ? num({ value: t.w ?? 1, min: 0, max: 10, step: 0.1, width: 56, title: 'Weight', onChange: (v) => edit('Constraint weight', () => { r.cons[ci].targets[ti] = { ...t, w: v }; }) }) : null)),
      c.type === 'aim' ? h('div.tg', h('span.grow', 'Points its'), select({ options: [['0,0,1', 'Z'], ['1,0,0', 'X'], ['0,1,0', 'Y'], ['0,0,-1', '−Z'], ['-1,0,0', '−X'], ['0,-1,0', '−Y']].map(([v, l]) => ({ value: v, label: l + ' axis' })), value: (c.aim || [0, 0, 1]).join(','), onChange: (v) => edit('Aim axis', () => { r.cons[ci] = { ...c, aim: v.split(',').map(Number) }; }) })) : null));
    return sec(h('span.grow', h('span.row', icon('link', 14), ' Constraints')), ...rows);
  }
  function drvSection(r, sec) {
    const name = (d) => `${CH_LABEL[d.ch] || A.CHANNELS[d.ch]?.label || d.ch}${A.CHANNELS[d.ch]?.type === 'vec3' ? ' ' + AXES[d.c || 0] : ''} ← ${E.rec(d.src.id)?.name || 'missing'} ${CH_LABEL[d.src.ch] || A.CHANNELS[d.src.ch]?.label || d.src.ch}${A.CHANNELS[d.src.ch]?.type === 'vec3' ? ' ' + AXES[d.src.c || 0] : ''}`;
    return sec(h('span.grow', h('span.row', icon('link', 14), ' Driven keys')), ...r.drv.map((d, i) => h('div.rg-row', h('span.small.grow', name(d)), h('span.small.muted', `${d.keys.length} keys`), iconBtn('trash-2', 'Remove', () => done(ops.removeDriven(r.id, i)), { size: 'sm' }))),
      h('div.row', button({ icon: 'link', label: 'Driven keys…', size: 'sm', onClick: drivenDialog })));
  }
  /** Items for the Add menu. */
  const addItems = () => [{ label: 'Draw joints', icon: 'git-commit-horizontal', onClick: startJoints }, { label: 'Skeleton', icon: 'person-standing', submenu: skeletonItems() }, { label: 'Control', icon: 'circle-dot', submenu: controlShapes() }];

  return { ops, menus, shelf, sections, addItems, startJoints, ikHandle, bindNow, bindDialog, drivenDialog, constrainSel, blendFromSel, sculptShape, setShow, get jointTool() { return jointApi; }, get keepOffset() { return keepOffset; } };
}
