// The ship and station editor's page (editor/index.html): the design being edited and everything the page shows
// about it, built on the editor's core (src/editor/). This module holds the state and the actions every panel uses
// (an edit as one undo step, selection, prefabs, files kept in the browser and written out), the top bar and the
// view bar, the keys, and starts the page. The viewport (viewport.js), the object list and prefab library (tree.js),
// the tools (panels.js) and the textures (texpanel.js) are mounted from here.
import * as E from '../index.js';
import { h, clear, num, parseNum, download, pickFile, modal, prompt, confirmBox } from './dom.js';
import { createStore, browserStorage, fileName } from './drafts.js';
import { createUndo } from './undo.js';
import * as C from './camera.js';
import { mountViewport } from './viewport.js';
import { mountTree } from './tree.js';
import { mountPanels } from './panels.js';

const store = createStore(browserStorage());
const P = store.readPrefs();
const oneOf = (v, list, dflt) => (list.includes(v) ? v : dflt);
const TOOLS = ['select', 'move', 'rotate', 'scale'], MODES = ['object', 'face', 'edge'], TABS = ['object', 'build', 'snaps', 'textures'];

/** Everything the page shows and works on. */
const S = {
  design: null, draftId: null, lib: null,
  scope: null, // null: the design; a prefab's id: that prefab, being edited
  sel: [], faces: [], edges: [], edgeObj: null, edgeMesh: null,
  mode: 'object',
  tool: oneOf(P.tool, TOOLS, 'move'),
  space: oneOf(P.space, E.transform.SPACES, 'world'),
  pivot: oneOf(P.pivot, E.transform.PIVOTS, 'origin'),
  snapOn: P.snapOn ?? true,
  snapStep: P.snapStep > 0 ? P.snapStep : 0.25,
  angleSnap: P.angleSnap > 0 ? P.angleSnap : 15,
  tol: E.coords.TOLERANCES.includes(P.tol) ? P.tol : 0.01,
  angleTol: E.coords.ANGLE_STEPS.includes(P.angleTol) ? P.angleTol : 1,
  posSpace: oneOf(P.posSpace, ['world', 'local'], 'world'),
  rotateBy: Number.isFinite(P.rotateBy) ? P.rotateBy : 15,
  layout: oneOf(P.layout, ['single', 'quad'], 'single'),
  main: oneOf(P.main, C.VIEW_KINDS, 'persp'),
  active: 'persp',
  cams: Object.fromEntries(C.VIEW_KINDS.map((k) => [k, C.makeCamera(k)])),
  pixel: !!P.pixel, showGrid: P.showGrid ?? true, showSnaps: P.showSnaps ?? true, showAxes: P.showAxes ?? true,
  tab: oneOf(P.tab, TABS, 'build'),
  texSource: 'design', texId: 'steel', texTool: 'pencil', texColor: null, texContiguous: true,
  version: 0, playing: false, collapsed: new Set(), dirty: false, lastSaved: null,
  sweepPreview: null,
};
S.active = S.main;

let undo = null, viewport = null, tree = null, panels = null;
const listeners = new Set();

// ───── the app every panel is given ─────
const app = {
  S, E, store,
  get d() { return S.design; },
  get undo() { return undo; },
  get viewport() { return viewport; },
  /** Options for the core's calls: the scope being edited. */
  get o() { return { scope: S.scope }; },
  edit, editLib, changed, libChanged, status, select, clearSelection, refresh: scheduleRefresh,
  camera, placement, savePrefs, saveNow, onRefresh: (f) => listeners.add(f),
  makePrefab, placePrefab, editPrefab, donePrefab, unlink, removePrefab, exportPrefabs, importPrefabs,
  duplicate, remove, group, ungroup, mirror, frameSelection: () => viewport && viewport.frameSelection(), frameAll: () => viewport && viewport.frameAll(),
  objectName, setTab, help,
};
export default app;

/** One edit to the design, as one undo step labeled `label`. A refusal or an error is said in the status line. */
function edit(label, fn) {
  let r;
  try { r = undo.edit('design', label, () => fn(S.design)); } catch (e) { status(`${label}: ${e.message}`, 'error'); changed(); return { ok: false, reason: e.message }; }
  if (r && r.ok === false) status(`${label}: ${r.reason}`, 'error');
  changed();
  return r;
}
/** One edit to the texture library, as one undo step. */
function editLib(label, fn) {
  let r;
  try { r = undo.edit('library', label, () => fn(S.lib)); } catch (e) { status(`${label}: ${e.message}`, 'error'); libChanged(); return { ok: false, reason: e.message }; }
  if (r && r.ok === false) status(`${label}: ${r.reason}`, 'error');
  libChanged();
  return r;
}
/** The design changed: drawn again, the panels brought up to date, the draft saved soon. */
let hadParts = false;
function changed() {
  S.version++;
  prune();
  S.dirty = true;
  scheduleSave();
  scheduleRefresh();
  if (viewport) {
    viewport.invalidate();
    // the first part in an empty view: framed, so it isn't a speck
    const has = E.design.objectsOf(S.design, S.scope).length > 0;
    if (has && !hadParts) viewport.frameAll();
    hadParts = has;
  }
}
let libTimer = null;
function libChanged() {
  clearTimeout(libTimer);
  libTimer = setTimeout(() => store.writeLibrary(E.textures.exportLibrary(S.lib)), 400);
  scheduleRefresh();
}

/** A message in the status line: 'info', 'ok' or 'error'. */
let statusTimer = null;
function status(text, kind = 'info') {
  const el = document.getElementById('status-msg');
  if (!el) return;
  el.textContent = text;
  el.className = 'status-' + kind;
  clearTimeout(statusTimer);
  if (kind !== 'error') statusTimer = setTimeout(() => { if (el.textContent === text) { el.textContent = ''; } }, 6000);
}

// ───── selection ─────
function select(ids, { add = false, toggle = false } = {}) {
  if (!add && !toggle) S.sel = [...new Set(ids)];
  else for (const id of ids) {
    const i = S.sel.indexOf(id);
    if (i >= 0) { if (toggle) S.sel.splice(i, 1); } else S.sel.push(id);
  }
  if (S.mode === 'object') { S.faces = []; }
  if (S.edgeObj && !S.sel.includes(S.edgeObj)) { S.edges = []; S.edgeObj = null; }
  scheduleRefresh();
  if (viewport) viewport.invalidate(true);
}
function clearSelection() { S.sel = []; S.faces = []; S.edges = []; S.edgeObj = null; scheduleRefresh(); if (viewport) viewport.invalidate(true); }
/** What's chosen kept to what's still there (after an undo, a removal, a prefab left). */
function prune() {
  if (S.scope && !S.design.prefabs.some((p) => p.id === S.scope)) S.scope = null;
  const has = (id) => E.design.hasObject(S.design, id, { scope: S.scope });
  S.sel = S.sel.filter(has);
  S.faces = S.faces.filter((f) => has(f.object) && E.design.getObject(S.design, f.object, { scope: S.scope }).mesh?.faces[f.face]);
  if (S.edgeObj && (!has(S.edgeObj) || E.design.getObject(S.design, S.edgeObj, { scope: S.scope }).mesh !== S.edgeMesh)) { S.edges = []; S.edgeObj = null; S.edgeMesh = null; }
  if (S.texSource === 'design' && !S.design.finishes[S.texId]) S.texId = Object.keys(S.design.finishes)[0] || null;
  if (S.texSource === 'library' && !S.lib.finishes[S.texId]) S.texId = Object.keys(S.lib.finishes)[0] || null;
}
function objectName(id) {
  const f = E.design.findObject(S.design, id);
  return f ? f.object.name : id;
}

// ───── views ─────
/** The active view's camera, for camera space: { right, up }. */
function camera() { return C.cameraSpace(C.basis(S.cams[S.active], 1)); }
/** Where a new part goes: the active view's center, on the snap increment when snapping. */
function placement() {
  const t = S.cams[S.active].target;
  return t.map((v) => (S.snapOn ? E.coords.roundTo(v, S.snapStep) : E.coords.roundTo(v, 0.001)));
}

// ───── arranging ─────
function needSel(what) { if (!S.sel.length) { status(`Choose something to ${what} first.`, 'error'); return false; } return true; }
function duplicate() {
  if (!needSel('duplicate')) return;
  const off = [S.snapOn ? S.snapStep : 0.5, 0, 0];
  const made = edit('Duplicate', (d) => E.design.duplicateObjects(d, S.sel, { scope: S.scope, offset: off }));
  if (Array.isArray(made)) { select(made); status(`Duplicated: ${made.length} object(s), ${num(off[0])} m along X.`, 'ok'); }
}
function remove() {
  if (!needSel('delete')) return;
  const n = S.sel.length;
  edit('Delete', (d) => { E.design.removeObjects(d, S.sel, { scope: S.scope }); });
  clearSelection();
  status(`Deleted ${n} object(s) (and what was inside them).`, 'ok');
}
function group() {
  if (!needSel('group')) return;
  const g = edit('Group', (d) => E.design.groupObjects(d, S.sel, { scope: S.scope }));
  if (typeof g === 'string') { select([g]); status(`Grouped as ${objectName(g)}.`, 'ok'); }
}
function ungroup() {
  if (!needSel('ungroup')) return;
  const kids = [];
  edit('Ungroup', (d) => {
    for (const id of S.sel) { const r = E.design.ungroup(d, id, { scope: S.scope }); if (!r.ok) return r; kids.push(...r.children); }
    return { ok: true };
  });
  if (kids.length) select(kids);
}
function mirror(axis, { copy = false } = {}) {
  if (!needSel('mirror')) return;
  const ids = edit(copy ? `Mirror copy across ${axis.toUpperCase()}` : `Mirror across ${axis.toUpperCase()}`, (d) => {
    const which = copy ? E.design.duplicateObjects(d, S.sel, { scope: S.scope }) : S.sel;
    E.transform.mirrorObjects(d, which, { axis, space: S.space, pivot: S.pivot, camera: camera(), scope: S.scope });
    return which;
  });
  if (Array.isArray(ids)) { if (copy) select(ids); status(`${copy ? 'Mirrored copy' : 'Mirrored'} across the ${S.space} ${axis.toUpperCase()} axis, about ${pivotName(S.pivot)}.`, 'ok'); }
}
const pivotName = (p) => ({ origin: "each one's own origin", center: "the selection's center", world: 'the world origin' }[p]);

// ───── prefabs ─────
async function makePrefab() {
  if (!needSel('make a prefab of')) return;
  const name = await prompt('Make a prefab', 'Name of the new prefab', S.sel.length === 1 ? objectName(S.sel[0]) : 'Prefab');
  if (name === null) return;
  const r = edit('Make prefab', (d) => E.prefabs.makePrefab(d, S.sel, { name: name || 'Prefab', scope: S.scope }));
  if (r && r.ok) { select([r.instance]); status(`Prefab "${name}" made; the selection is now a copy of it. Place more from the prefab library.`, 'ok'); }
}
function placePrefab(pid) {
  const r = edit('Place prefab', (d) => E.prefabs.placeInstance(d, pid, { scope: S.scope, position: placement() }));
  if (r && r.ok) { select([r.id]); status(`Placed a copy of ${E.prefabs.getPrefab(S.design, pid).name} at ${placement().map((v) => num(v)).join(', ')}.`, 'ok'); }
}
function editPrefab(pid) {
  S.scope = pid;
  hadParts = E.design.objectsOf(S.design, S.scope).length > 0;
  clearSelection();
  S.version++;
  scheduleRefresh();
  if (viewport) { viewport.invalidate(); viewport.frameAll(); }
  status(`Editing the prefab ${E.prefabs.getPrefab(S.design, pid).name}: every copy follows. Done (top of the view) goes back to the design.`, 'info');
}
function donePrefab() {
  if (!S.scope) return;
  const name = E.prefabs.getPrefab(S.design, S.scope).name;
  S.scope = null;
  hadParts = E.design.objectsOf(S.design, S.scope).length > 0;
  clearSelection();
  S.version++;
  scheduleRefresh();
  if (viewport) { viewport.invalidate(); viewport.frameAll(); }
  status(`Back to the design; every copy of ${name} shows the change.`, 'ok');
}
function unlink(id) {
  const r = edit('Unlink copy', (d) => E.prefabs.unlinkInstance(d, id, { scope: S.scope }));
  if (r && r.ok) status(`${objectName(id)} unlinked: it is a group of its own now and no longer follows the prefab.`, 'ok');
}
async function removePrefab(pid) {
  const p = E.prefabs.getPrefab(S.design, pid), uses = E.prefabs.instancesOf(S.design, pid).length;
  if (!uses) {
    if (!(await confirmBox('Delete prefab', `Delete the prefab ${p.name}? It has no copies placed.`, 'Delete', { danger: true }))) return;
    edit('Delete prefab', (d) => E.prefabs.removePrefab(d, pid));
    return;
  }
  modal('Delete prefab', [h('p', {}, `${p.name} has ${uses} copy(ies) placed. What should happen to them?`)], [
    { label: 'Cancel' },
    { label: 'Unlink them (keep as groups)', onclick: () => { edit('Delete prefab', (d) => E.prefabs.removePrefab(d, pid, { instances: 'unlink' })); } },
    { label: 'Delete them too', danger: true, onclick: () => { edit('Delete prefab', (d) => E.prefabs.removePrefab(d, pid, { instances: 'remove' })); } },
  ]);
}
function exportPrefabs(ids) {
  if (!ids.length) { status('No prefabs to export.', 'error'); return; }
  const text = E.prefabs.exportPrefabs(S.design, ids);
  download(fileName(ids.length === 1 ? E.prefabs.getPrefab(S.design, ids[0]).name : `${S.design.name}-prefabs`, '.prefabs.json'), text);
  status(`Exported ${ids.length} prefab(s) with the finishes they use.`, 'ok');
}
async function importPrefabs() {
  const f = await pickFile();
  if (!f) return;
  const r = edit('Import prefabs', (d) => E.prefabs.importPrefabs(d, f.text));
  if (r && r.ok) status(`Imported ${r.prefabs.length} prefab(s) from ${f.name}${Object.keys(r.finishes.renamed).length ? `; finishes renamed: ${Object.entries(r.finishes.renamed).map(([a, b]) => `${a}→${b}`).join(', ')}` : ''}.`, 'ok');
}

// ───── files ─────
let saveTimer = null;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 900); }
function partsCount() { try { return E.scene.parts(S.design).length; } catch { return 0; } }
/** The draft written to the browser now. */
function saveNow() {
  clearTimeout(saveTimer);
  const ok = store.write(S.draftId, E.io.saveDesign(S.design), { name: S.design.name, parts: partsCount() });
  store.setCurrent(S.draftId);
  S.dirty = false;
  S.lastSaved = Date.now();
  refreshTop();
  return ok;
}
function openDesign(design, draftId, { frame = true } = {}) {
  S.design = design; S.draftId = draftId; S.scope = null;
  S.sel = []; S.faces = []; S.edges = []; S.edgeObj = null;
  const hd = E.history.createHistory(design);
  if (undo) undo.replace('design', hd);
  else undo = createUndo({ design: hd, library: E.history.createHistory(S.lib) });
  store.setCurrent(draftId);
  S.version++;
  prune();
  hadParts = design.objects.length > 0;
  scheduleRefresh();
  if (viewport) { viewport.invalidate(); if (frame) viewport.frameAll(); }
}
async function newDesign() {
  if (S.dirty) saveNow();
  const name = await prompt('New design', 'Name of the new design', 'Untitled design');
  if (name === null) return;
  openDesign(E.design.createDesign({ name: name || 'Untitled design' }), store.newId());
  saveNow();
  status(`A new design: ${S.design.name}. The one before is kept in Open.`, 'ok');
}
function openDialog() {
  if (S.dirty) saveNow();
  const list = store.list();
  const rows = list.map((dft) => h('div', { class: 'draft-row' + (dft.id === S.draftId ? ' current' : '') },
    h('div', { class: 'draft-name' }, h('strong', {}, dft.name), h('small', {}, `${dft.parts} part(s) · ${new Date(dft.updated).toLocaleString()}${dft.id === S.draftId ? ' · open now' : ''}`)),
    h('button', { onclick: () => { const text = store.read(dft.id); const r = text ? E.io.loadDesign(text) : { ok: false, reason: 'the draft is empty' }; if (!r.ok) { status(`Could not open ${dft.name}: ${r.reason}`, 'error'); return; } openDesign(r.design, dft.id); m.close(); status(`Opened ${dft.name}.${r.warnings.length ? ' ' + r.warnings.length + ' warning(s): ' + r.warnings[0] : ''}`, r.warnings.length ? 'info' : 'ok'); } }, 'Open'),
    h('button', { class: 'danger', disabled: dft.id === S.draftId, title: dft.id === S.draftId ? 'This is the design open now' : 'Delete this draft', onclick: async () => { if (await confirmBox('Delete draft', `Delete the draft ${dft.name} from this browser? (Export it first to keep a copy.)`, 'Delete', { danger: true })) { store.remove(dft.id); m.close(); openDialog(); } } }, 'Delete')));
  const note = store.persistent ? 'Drafts are kept in this browser and saved as you work.' : 'This browser is not keeping anything (storage is off): export your design to keep it.';
  const m = modal('Open a design', [h('p', { class: 'muted' }, note), rows.length ? h('div', { class: 'draft-list' }, rows) : h('p', {}, 'No drafts yet.')], [{ label: 'Close' }], { wide: true });
}
async function saveAsCopy() {
  const name = await prompt('Save as a copy', 'Name of the copy', `${S.design.name} copy`);
  if (name === null) return;
  saveNow();
  const r = E.io.loadDesign(E.io.saveDesign(S.design));
  r.design.name = name || `${S.design.name} copy`;
  openDesign(r.design, store.newId(), { frame: false });
  saveNow();
  status(`Saved as ${S.design.name}; that copy is open now (the original is kept).`, 'ok');
}
function exportDesign() {
  download(fileName(S.design.name, '.design.json'), E.io.saveDesign(S.design));
  status(`Exported ${S.design.name} as a design file.`, 'ok');
}
async function importDesign() {
  const f = await pickFile();
  if (!f) return;
  const r = E.io.loadDesign(f.text);
  if (!r.ok) { status(`${f.name} could not be imported: ${r.reason}`, 'error'); return; }
  if (S.dirty) saveNow();
  openDesign(r.design, store.newId());
  saveNow();
  status(`Imported ${r.design.name} from ${f.name} as a new draft.${r.warnings.length ? ` ${r.warnings.length} warning(s): ${r.warnings[0]}` : ''}`, r.warnings.length ? 'info' : 'ok');
}
function exportGame() {
  const d = S.design, f = { id: E.design.slug(d.id || d.name), name: d.name, role: '', manufacturer: '', sizeClass: 'small', design: '', revision: 1 };
  const inputs = {};
  const field = (k, label, el) => { inputs[k] = el; return h('label', { class: 'field' }, h('span', {}, label), el); };
  const out = h('div', { class: 'export-out' });
  const make = () => {
    const meta = { id: inputs.id.value, name: inputs.name.value, role: inputs.role.value, manufacturer: inputs.manufacturer.value, sizeClass: inputs.sizeClass.value, design: inputs.design.value, revision: parseNum(inputs.revision.value) || 1 };
    return E.io.exportProposal(S.design, meta);
  };
  const show = () => {
    const x = make(), g = x.geometry;
    clear(out, 
      h('p', {}, `${g.exterior.length} face(s) from ${g.parts.length} part(s), ${Object.keys(x.materials.materials).length} finish(es), ${g.axes.length} axis(es); ${num(g.ship.dimensions.length, 2)} × ${num(g.ship.dimensions.beam, 2)} × ${num(g.ship.dimensions.height, 2)} m; ${num(g.ship.mass, 1)} kg.`),
      x.warnings.length ? h('ul', { class: 'warn' }, x.warnings.map((w) => h('li', {}, w))) : null,
      h('p', { class: 'muted' }, `Both files in the ship proposals' own shape (as tools/ship-import.mjs reads a proposal's folder). Keep them in a folder of their own, designs/${g.ship.id}/, not proposals/.`));
  };
  const body = [
    field('id', 'Id (the folder name)', h('input', { type: 'text', value: f.id, oninput: show })),
    field('name', 'Name', h('input', { type: 'text', value: f.name, oninput: show })),
    field('role', 'Role', h('input', { type: 'text', value: f.role, placeholder: 'hauler, scout, station module…' })),
    field('manufacturer', 'Manufacturer', h('input', { type: 'text', value: f.manufacturer })),
    field('sizeClass', 'Size class', h('select', {}, ['small', 'medium', 'large'].map((s) => h('option', { value: s }, s)))),
    field('design', 'Design notes', h('input', { type: 'text', value: f.design })),
    field('revision', 'Revision', h('input', { type: 'number', value: f.revision, min: 1, step: 1 })),
    out,
  ];
  modal('Export for the game', body, [
    { label: 'Close' },
    { label: 'Download materials.json', onclick: () => { download('materials.json', make().files['materials.json']); return false; } },
    { label: 'Download geometry.json', primary: true, onclick: () => { download('geometry.json', make().files['geometry.json']); status('geometry.json downloaded; download materials.json too.', 'ok'); return false; } },
  ], { wide: true });
  show();
}

// ───── panels refreshed together, the focused box kept ─────
let refreshQueued = false;
function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => { refreshQueued = false; refreshAll(); });
}
function refreshAll() {
  const keep = keepFocus();
  refreshTop();
  refreshViewbar();
  if (tree) tree.refresh();
  if (panels) panels.refresh();
  for (const f of listeners) f();
  keep();
}
/** The box being typed in (by its data-k), its caret and its text, and the panels' scroll, put back after a rebuild. */
// (a box whose value was just committed shows the model's value after the rebuild, not what was typed)
document.addEventListener('change', (e) => { if (e.target && e.target.dataset) e.target.dataset.committed = '1'; }, true);
function keepFocus() {
  const a = document.activeElement, k = a && a.dataset ? a.dataset.k : null;
  const scrolls = [...document.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollTop]);
  const val = k && 'value' in a && !a.dataset.committed ? a.value : null, s0 = k && a.selectionStart, s1 = k && a.selectionEnd;
  return () => {
    for (const [key, top] of scrolls) { const el = document.querySelector(`[data-scroll="${key}"]`); if (el) el.scrollTop = top; }
    if (!k) return;
    const b = document.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (!b || b === a) return;
    if (val !== null && b.type !== 'checkbox' && b.tagName !== 'SELECT') b.value = val;
    b.focus();
    try { if (s0 !== null && s0 !== undefined) b.setSelectionRange(s0, s1); } catch { /* not a text box */ }
  };
}
function setTab(t) { S.tab = t; savePrefs(); scheduleRefresh(); }

// ───── the top bar ─────
const menu = (label, items) => {
  const list = h('div', { class: 'menu-list', hidden: true, role: 'menu' });
  const btn = h('button', { class: 'menu-btn', 'aria-haspopup': 'true', onclick: (e) => { e.stopPropagation(); const open = list.hidden; closeMenus(); list.hidden = !open; } }, label + ' ▾');
  for (const it of items) {
    if (it === '-') { list.append(h('div', { class: 'menu-sep' })); continue; }
    list.append(h('button', { role: 'menuitem', onclick: () => { closeMenus(); it.run(); } }, h('span', {}, it.label), it.key ? h('kbd', {}, it.key) : null));
  }
  return h('div', { class: 'menu' }, btn, list);
};
const closeMenus = () => document.querySelectorAll('.menu-list').forEach((m) => { m.hidden = true; });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu')) closeMenus(); });

function buildTop() {
  const top = document.getElementById('top');
  clear(top, 
    h('div', { class: 'brand' }, h('span', { class: 'mark' }, '◇'), h('div', {}, h('small', {}, 'SPACE WANDERER'), h('strong', {}, 'Ship & station editor'))),
    menu('File', [
      { label: 'New design…', run: newDesign },
      { label: 'Open…', run: openDialog },
      { label: 'Save', key: 'Ctrl+S', run: () => { const ok = saveNow(); status(ok ? 'Saved in this browser.' : 'Kept for this session only: this browser is not keeping anything. Export the design to keep it.', ok ? 'ok' : 'error'); } },
      { label: 'Save as a copy…', run: saveAsCopy },
      '-',
      { label: 'Import design (.json)…', run: importDesign },
      { label: 'Export design (.json)', run: exportDesign },
      { label: 'Export for the game…', run: exportGame },
      '-',
      { label: 'Import prefabs…', run: importPrefabs },
      { label: 'Export all prefabs', run: () => exportPrefabs(S.design.prefabs.map((p) => p.id)) },
    ]),
    menu('Edit', [
      { label: 'Undo', key: 'Ctrl+Z', run: doUndo },
      { label: 'Redo', key: 'Ctrl+Y', run: doRedo },
      '-',
      { label: 'Duplicate', key: 'Ctrl+D', run: duplicate },
      { label: 'Delete', key: 'Del', run: remove },
      { label: 'Group', key: 'Ctrl+G', run: group },
      { label: 'Ungroup', key: 'Ctrl+Shift+G', run: ungroup },
      { label: 'Make prefab from selection…', run: makePrefab },
      '-',
      { label: 'Select all', key: 'Ctrl+A', run: () => select(E.design.rootsOf(S.design, { scope: S.scope })) },
      { label: 'Select none', key: 'Esc', run: clearSelection },
    ]),
    h('button', { id: 'undo-btn', class: 'icon-btn', onclick: doUndo, title: 'Undo (Ctrl+Z)' }, '↶ Undo'),
    h('button', { id: 'redo-btn', class: 'icon-btn', onclick: doRedo, title: 'Redo (Ctrl+Y)' }, '↷ Redo'),
    h('label', { class: 'design-name' }, h('span', {}, 'Design'), h('input', { id: 'design-name', type: 'text', 'data-k': 'design-name', title: 'The design\'s name', onchange: (e) => { const v = e.target.value.trim() || 'Untitled design'; edit('Rename design', (d) => { d.name = v; }); } })),
    h('span', { id: 'save-state', class: 'muted' }),
    h('span', { class: 'spacer' }),
    h('button', { onclick: help, title: 'Mouse and keys (H or ?)' }, '? Help'),
    h('a', { class: 'button', href: '../index.html', title: 'Back to the game (your designs stay in this browser)' }, '← Back to the game'),
  );
}
function refreshTop() {
  const u = document.getElementById('undo-btn'), r = document.getElementById('redo-btn'), n = document.getElementById('design-name'), s = document.getElementById('save-state');
  if (!u) return;
  u.disabled = !undo.canUndo(); r.disabled = !undo.canRedo();
  u.title = undo.canUndo() ? `Undo ${undo.undoLabel()} (Ctrl+Z)` : 'Nothing to undo';
  r.title = undo.canRedo() ? `Redo ${undo.redoLabel()} (Ctrl+Y)` : 'Nothing to redo';
  if (document.activeElement !== n) n.value = S.design.name;
  s.textContent = !store.persistent ? 'not kept: storage is off' : S.dirty ? 'saving…' : S.lastSaved ? 'saved' : '';
  s.className = store.persistent ? 'muted' : 'status-error';
  document.title = `${S.design.name} · Ship & station editor`;
}
const midDrag = () => { status('Let go first (a drag or a paint stroke is under way); then undo or redo.', 'info'); };
function doUndo() { if (undo.open) return midDrag(); const n = undo.undo(); if (n) { if (n === 'design') changed(); else libChanged(); status(`Undone (${n === 'design' ? 'design' : 'texture library'}).`, 'info'); } else status('Nothing to undo.', 'info'); }
function doRedo() { if (undo.open) return midDrag(); const n = undo.redo(); if (n) { if (n === 'design') changed(); else libChanged(); status(`Redone (${n === 'design' ? 'design' : 'texture library'}).`, 'info'); } else status('Nothing to redo.', 'info'); }

// ───── the view bar ─────
function seg(name, options, value, set, { title = {} } = {}) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': name }, options.map(([v, label]) => h('button', { 'aria-pressed': String(value === v), title: title[v] || label, onclick: () => set(v) }, label)));
}
function buildViewbar() {
  const bar = document.getElementById('viewbar');
  const setView = (v) => { if (v === 'quad') S.layout = S.layout === 'quad' ? 'single' : 'quad'; else { S.layout = 'single'; S.main = v; S.active = v; } savePrefs(); viewport.relayout(); scheduleRefresh(); };
  clear(bar, 
    seg('Views', [['persp', 'Persp'], ['top', 'Top'], ['front', 'Front'], ['side', 'Side']], S.layout === 'single' ? S.main : null, setView, { title: { persp: 'Perspective (5)', top: 'Top: looking down (6)', front: 'Front: looking aft at the bow (7)', side: 'Side: from starboard (8)' } }),
    h('button', { 'aria-pressed': String(S.layout === 'quad'), title: 'Four views at once (0)', onclick: () => setView('quad') }, '⊞ Quad'),
    h('span', { class: 'sep' }),
    seg('Pick', [['object', 'Objects'], ['face', 'Faces'], ['edge', 'Edges']], S.mode, setMode, { title: { object: 'Pick objects (1)', face: 'Pick faces, to give them a finish (2)', edge: 'Pick edges, to chamfer them (3)' } }),
    h('span', { class: 'sep' }),
    seg('Gizmo', [['select', '⬚'], ['move', '✥ Move'], ['rotate', '⟳ Rotate'], ['scale', '⤢ Scale']], S.tool, (v) => { S.tool = v; savePrefs(); scheduleRefresh(); viewport.invalidate(true); }, { title: { select: 'No gizmo (Q)', move: 'Move gizmo (W)', rotate: 'Rotate gizmo (E)', scale: 'Scale gizmo (R)' } }),
    h('label', { class: 'inline', title: 'Space the gizmos, nudges, moves and turns follow' }, 'Space ', h('select', { 'data-k': 'vb-space', onchange: (e) => { S.space = e.target.value; savePrefs(); scheduleRefresh(); viewport.invalidate(true); } }, E.transform.SPACES.map((s) => h('option', { value: s, selected: S.space === s }, s[0].toUpperCase() + s.slice(1))))),
    h('label', { class: 'inline', title: 'What a turn, a scale or a mirror turns about' }, 'Pivot ', h('select', { 'data-k': 'vb-pivot', onchange: (e) => { S.pivot = e.target.value; savePrefs(); scheduleRefresh(); viewport.invalidate(true); } }, [['origin', 'Own origins'], ['center', 'Selection center'], ['world', 'World origin']].map(([v, l]) => h('option', { value: v, selected: S.pivot === v }, l)))),
    h('span', { class: 'sep' }),
    h('label', { class: 'inline check', title: 'Drags snap to the snap increment and the angle step (S)' }, h('input', { type: 'checkbox', checked: S.snapOn, onchange: (e) => { S.snapOn = e.target.checked; savePrefs(); scheduleRefresh(); } }), 'Snap'),
    h('label', { class: 'inline', title: 'The snap increment (m): drags snap to it, the nudge moves exactly this far' }, h('input', { type: 'number', class: 'w5', 'data-k': 'vb-step', min: 0.001, step: 0.05, value: S.snapStep, onchange: (e) => setSnapStep(e.target.value) }), 'm'),
    h('label', { class: 'inline', title: 'The angle step a rotate drag snaps to (degrees)' }, h('input', { type: 'number', class: 'w4', 'data-k': 'vb-angle', min: 0.1, step: 1, value: S.angleSnap, onchange: (e) => { const v = parseNum(e.target.value); if (v > 0) { S.angleSnap = v; savePrefs(); } scheduleRefresh(); } }), '°'),
    h('span', { class: 'sep' }),
    h('button', { 'aria-pressed': String(S.showGrid), title: 'Grid (G)', onclick: () => toggle('showGrid') }, 'Grid'),
    h('button', { 'aria-pressed': String(S.showSnaps), title: 'Show snap points', onclick: () => toggle('showSnaps') }, 'Snaps'),
    h('button', { 'aria-pressed': String(S.showAxes), title: 'Show rotation axes', onclick: () => toggle('showAxes') }, 'Axes'),
    h('button', { 'aria-pressed': String(S.pixel), title: "The game's own 320×180 pixels (P)", onclick: () => toggle('pixel') }, '320×180'),
    h('button', { title: 'Frame the selection (F); everything (A)', onclick: () => (S.sel.length ? viewport.frameSelection() : viewport.frameAll()) }, '⌖ Frame'),
  );
}
function refreshViewbar() { if (viewport) buildViewbar(); }
function setSnapStep(v) {
  const n = parseNum(v);
  if (n > 0) { S.snapStep = n; savePrefs(); status(`Snap increment ${num(n)} m: nudges move exactly this far; drags snap to it.`, 'info'); }
  else status('The snap increment must be more than zero.', 'error');
  scheduleRefresh();
}
function toggle(k) { S[k] = !S[k]; savePrefs(); scheduleRefresh(); viewport.invalidate(); }
function setMode(m) {
  S.mode = m;
  if (m === 'edge') {
    const id = S.sel.find((x) => E.design.getObject(S.design, x, { scope: S.scope }).mesh);
    if (id && S.edgeObj !== id) { S.edgeObj = id; S.edgeMesh = E.design.getObject(S.design, id, { scope: S.scope }).mesh; S.edges = []; }
    status('Edges: click an edge of a part to choose it (Shift adds more), then Chamfer in Build.', 'info');
  } else if (m === 'face') status('Faces: click a face (Shift adds more), then apply a finish in Textures.', 'info');
  scheduleRefresh();
  if (viewport) viewport.invalidate(true);
}

let prefsTimer = null;
function savePrefs() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => store.writePrefs({ tool: S.tool, space: S.space, pivot: S.pivot, snapOn: S.snapOn, snapStep: S.snapStep, angleSnap: S.angleSnap, tol: S.tol, angleTol: S.angleTol, posSpace: S.posSpace, rotateBy: S.rotateBy, layout: S.layout, main: S.main, pixel: S.pixel, showGrid: S.showGrid, showSnaps: S.showSnaps, showAxes: S.showAxes, tab: S.tab }), 300);
}

// ───── help ─────
function help() {
  const rows = (list) => h('table', { class: 'keys' }, list.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v))));
  modal('Mouse and keys', [
    h('div', { class: 'help-cols' },
      h('div', {},
        h('h3', {}, 'Mouse in a view'),
        rows([
          ['Left drag on empty space', 'Turn round (perspective) · slide (top, front, side)'],
          ['Right drag', 'Turn round (perspective) · slide (flat views)'],
          ['Middle drag, Shift + drag', 'Slide the view'],
          ['Wheel', 'Zoom (flat views: about the mouse)'],
          ['Click', 'Pick the outermost group; click again to go a level in'],
          ['Alt + click, double-click', 'Pick the part itself'],
          ['Shift + click', 'Add to (or take from) the selection'],
          ['Drag a gizmo handle', 'Move, turn or scale; snaps when Snap is on; Esc puts it back'],
        ]),
        h('h3', {}, 'Picking'),
        rows([['1', 'Objects'], ['2', 'Faces (to give them a finish)'], ['3', 'Edges of a part (to chamfer them)']]),
        h('h3', {}, 'Views'),
        rows([['5 6 7 8', 'Perspective, top, front, side'], ['0', 'Four views at once'], ['F', 'Frame the selection'], ['A, Home', 'Frame everything'], ['G', 'Grid on or off'], ['P', "The game's 320×180 pixels"]])),
      h('div', {},
        h('h3', {}, 'Gizmos and moving'),
        rows([
          ['Q W E R', 'No gizmo, move, rotate, scale'],
          ['← → ↑ ↓', 'Nudge along X and Y by exactly the snap increment'],
          ['PgUp PgDn', 'Nudge along Z'],
          ['S', 'Snapping on or off'],
        ]),
        h('h3', {}, 'Editing'),
        rows([
          ['Ctrl+Z', 'Undo'], ['Ctrl+Y, Ctrl+Shift+Z', 'Redo'], ['Ctrl+D', 'Duplicate'], ['Del, Backspace', 'Delete'],
          ['Ctrl+G', 'Group'], ['Ctrl+Shift+G', 'Ungroup'], ['Ctrl+A', 'Select all'], ['Esc', 'Select none (or cancel a drag)'],
          ['Ctrl+S', 'Save now (drafts save themselves as you work)'], ['H, ?', 'This help'],
        ]),
        h('h3', {}, 'The frame'),
        h('p', {}, 'Meters. +X is east (a ship\'s fore), +Y north (its port side), +Z up, as in a CAD program; Export for the game turns Y over to the game\'s (+Y starboard). Camera space: X to the view\'s right, Y up it, Z the way it looks.'))),
  ], [{ label: 'Close' }], { wide: true });
}

// ───── keys ─────
function onKey(e) {
  const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  if (document.querySelector('.modal-back')) return;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key;
  if (typing) {
    if (k === 'Escape') t.blur();
    return;
  }
  if (ctrl && (k === 'z' || k === 'Z') && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
  if (ctrl && (k === 'y' || k === 'Y' || ((k === 'z' || k === 'Z') && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
  if (ctrl && (k === 's' || k === 'S')) { e.preventDefault(); const ok = saveNow(); status(ok ? 'Saved in this browser.' : 'Not kept: this browser is not keeping anything.', ok ? 'ok' : 'error'); return; }
  if (ctrl && (k === 'd' || k === 'D')) { e.preventDefault(); duplicate(); return; }
  if (ctrl && (k === 'g' || k === 'G')) { e.preventDefault(); if (e.shiftKey) ungroup(); else group(); return; }
  if (ctrl && (k === 'a' || k === 'A')) { e.preventDefault(); select(E.design.rootsOf(S.design, { scope: S.scope })); return; }
  if (ctrl || e.altKey) return;
  const nudgeKeys = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowDown: ['y', -1], ArrowUp: ['y', 1], PageDown: ['z', -1], PageUp: ['z', 1] };
  if (nudgeKeys[k]) { e.preventDefault(); nudge(...nudgeKeys[k]); return; }
  const map = {
    Delete: remove, Backspace: remove,
    q: () => setTool('select'), w: () => setTool('move'), e: () => setTool('rotate'), r: () => setTool('scale'),
    1: () => setMode('object'), 2: () => setMode('face'), 3: () => setMode('edge'),
    5: () => viewKey('persp'), 6: () => viewKey('top'), 7: () => viewKey('front'), 8: () => viewKey('side'), 0: () => viewKey('quad'),
    f: () => (S.sel.length ? viewport.frameSelection() : viewport.frameAll()), a: () => viewport.frameAll(), Home: () => viewport.frameAll(),
    g: () => toggle('showGrid'), p: () => toggle('pixel'), s: () => { S.snapOn = !S.snapOn; savePrefs(); scheduleRefresh(); status(`Snapping ${S.snapOn ? 'on' : 'off'}.`, 'info'); },
    h: help, '?': help,
    Escape: () => { if (viewport && viewport.cancelDrag()) return; closeMenus(); clearSelection(); },
  };
  const f = map[k] || map[k.toLowerCase()];
  if (f) { e.preventDefault(); f(); }
}
function setTool(t) { S.tool = t; savePrefs(); scheduleRefresh(); viewport.invalidate(true); }
function viewKey(v) {
  if (v === 'quad') S.layout = S.layout === 'quad' ? 'single' : 'quad';
  else { S.layout = 'single'; S.main = v; S.active = v; }
  savePrefs(); viewport.relayout(); scheduleRefresh();
}
/** The snap nudge: exactly one snap increment along an axis of the chosen space. */
function nudge(axis, sign) {
  if (!S.sel.length) { status('Choose something to nudge first.', 'error'); return; }
  const r = edit(`Nudge ${sign > 0 ? '+' : '−'}${axis.toUpperCase()}`, (d) => { E.coords.nudge(d, S.sel, { axis, sign, step: S.snapStep, space: S.space, camera: camera(), scope: S.scope }); });
  if (!(r && r.ok === false)) status(`Nudged ${sign > 0 ? '+' : '−'}${num(S.snapStep)} m along ${S.space} ${axis.toUpperCase()} (exactly the snap increment).`, 'ok');
}
app.nudge = nudge;
app.setMode = setMode;

// ───── start ─────
/** The texture library kept in the browser (its sound finishes), or a new one holding the plain steel. */
function loadLibrary() {
  const text = store.readLibrary();
  if (text) {
    const lib = E.textures.createLibrary(), r = E.textures.importLibrary(lib, text);
    if (r.ok && Object.keys(lib.finishes).length) return lib;
  }
  return E.textures.createLibrary(E.design.defaultFinishes());
}
function loadFirst() {
  const tryOpen = (id) => { const t = store.read(id); if (!t) return null; const r = E.io.loadDesign(t); return r.ok ? r.design : null; };
  const cur = store.current();
  if (cur) { const d = tryOpen(cur); if (d) return [d, cur]; }
  for (const dft of store.list()) { const d = tryOpen(dft.id); if (d) return [d, dft.id]; }
  return [E.design.createDesign({ name: 'Untitled design' }), store.newId()];
}
function start() {
  S.lib = loadLibrary();
  const [d, id] = loadFirst();
  openDesign(d, id, { frame: false });
  S.lastSaved = store.read(id) ? Date.now() : null;
  S.dirty = !store.read(id);
  buildTop();
  viewport = mountViewport(app, document.getElementById('views'));
  buildViewbar();
  tree = mountTree(app, document.getElementById('left'));
  panels = mountPanels(app, document.getElementById('right'));
  document.addEventListener('keydown', onKey);
  window.addEventListener('pagehide', () => { if (S.dirty) saveNow(); clearTimeout(libTimer); store.writeLibrary(E.textures.exportLibrary(S.lib)); });
  window.addEventListener('beforeunload', () => { if (S.dirty) saveNow(); });
  refreshAll();
  viewport.frameAll();
  if (!store.persistent) status('This browser is not keeping anything (storage is off): export your design to keep it.', 'error');
  else status(`${S.design.name} open. Add parts from Build; H for the mouse and keys.`, 'info');
  window.__editor = app; // (for checking the page from a test or the console)
}
start();
