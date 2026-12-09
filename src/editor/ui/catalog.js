// The Catalog: one click opens any of the models in Codex's pack (proposals/codex-editor-assets/, listed by its
// catalog.json) or one of the game's own ship proposals (proposals/<id>/), fetched from the page's own server and
// brought in by the editor's core (src/editor/proposal.js) as a new design, the one open before kept; or a proposal's
// files picked from disk (Import from the game). The pack's finishes are fetched here too, for the texture library.
// How long the files took, the import, and the first drawing are measured and said.
import { h, clear, modal } from './dom.js';

export const PACK = '../proposals/codex-editor-assets/';
/** The game's own proposals in the shape the editor reads (a geometry.json and a materials.json). */
export const GAME = [
  { id: 'latchwing', name: 'Latchwing', type: 'ship' },
  { id: 'glassjack', name: 'Glassjack', type: 'ship' },
  { id: 'sounder', name: 'Sounder', type: 'ship' },
  { id: 'station-concourse', name: 'Lantern Crown concourse (the game\'s rooms)', type: 'station' },
];
/** The files beside a proposal's geometry that are kept with it and written back. */
const KEPT_FILES = ['actions.json', 'editor-wiring.json'];

const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url.replace(/^\.\.\//, '')}`); return r.text(); };
const maybe = async (url) => { try { const r = await fetch(url); return r.ok ? await r.text() : null; } catch { return null; } };

export function mountCatalog(app) {
  const { S, E } = app;
  let packList = null;

  /** The pack's list (its catalog.json), fetched once. */
  async function pack() {
    if (packList) return packList;
    packList = JSON.parse(await text(`${PACK}catalog.json`));
    return packList;
  }

  /**
   * A proposal's files fetched from a folder and opened as a new design: { ok, ms: { fetch, import }, report } or
   * { ok: false, reason }. `label` names it in what's said.
   */
  async function openFolder(folder, label, keep = KEPT_FILES) {
    const t0 = performance.now();
    let g, m;
    try { [g, m] = await Promise.all([text(`${folder}geometry.json`), maybe(`${folder}materials.json`)]); } catch (e) { return { ok: false, reason: `could not read its files (${e.message})` }; }
    const files = {};
    for (const [name, t] of await Promise.all(keep.map(async (f) => [f, await maybe(`${folder}${f}`)]))) {
      if (t === null) continue;
      try { files[name] = JSON.parse(t); } catch { files[name] = t; }
    }
    const t1 = performance.now();
    return open(g, m, files, label, { fetch: t1 - t0, t1 });
  }
  /** The import itself, and the design opened. */
  function open(g, m, files, label, { fetch = 0, t1 = performance.now() } = {}) {
    let r;
    try { r = E.proposal.importProposal(g, { materials: m, files }); } catch (e) { return { ok: false, reason: e.message }; }
    if (!r.ok) return r;
    const t2 = performance.now();
    app.openImported(r.design, { label, report: r.report, ms: { fetch, import: t2 - t1 }, materials: m !== null && m !== undefined });
    return { ok: true, report: r.report, ms: { fetch, import: t2 - t1 } };
  }

  async function show() {
    const body = h('div', { class: 'catalog' }, h('p', { class: 'muted' }, 'Reading the catalog…'));
    const m = modal('Catalog', [body], [{ label: 'Close' }], { wide: true });
    let list;
    try { list = await pack(); } catch (e) { list = []; body.prepend(h('p', { class: 'warn' }, `Codex's pack could not be read (${e.message}); serve the repository's root and open editor/index.html from it.`)); }
    const go = async (folder, label, btn, keep) => {
      btn.disabled = true;
      btn.classList.add('busy');
      app.status(`Opening ${label}…`, 'info');
      const r = await openFolder(folder, label, keep);
      btn.disabled = false;
      btn.classList.remove('busy');
      if (!r.ok) { app.status(`${label} could not be opened: ${r.reason}`, 'error'); return; }
      m.close();
    };
    const card = (folder, label, sub, counts, keep = KEPT_FILES) => {
      const btn = h('button', { class: 'cat-item', title: `Open ${label} as a new design (the one open now is kept)`, onclick: () => go(folder, label, btn, keep) },
        h('strong', {}, label), h('small', {}, sub), counts ? h('small', { class: 'muted' }, counts) : null);
      return btn;
    };
    const groups = new Map();
    for (const it of list) { if (!groups.has(it.group)) groups.set(it.group, []); groups.get(it.group).push(it); }
    clear(body,
      h('p', { class: 'muted' }, 'One click opens a model as a new design; the design open now is kept in Open. Rooms, doors, windows, interactions, actions and wiring come along untouched and go back out with Export for the game.'),
      h('h3', {}, `Codex's pack (${list.length})`),
      ...[...groups].map(([g, items]) => h('div', { class: 'cat-group' }, h('h4', {}, g),
        h('div', { class: 'cat-grid' }, items.map((it) => card(`${PACK}${it.files}`, it.name, it.type, `${it.rooms} room(s) · ${it.exteriorParts} exterior, ${it.interiorParts} interior records`))))),
      h('h3', {}, "The game's proposals (proposals/)"),
      h('div', { class: 'cat-grid' }, GAME.map((it) => card(`../proposals/${it.id}/`, it.name, it.type, `proposals/${it.id}/`, ['actions.json']))),
      h('h3', {}, 'From disk'),
      h('div', { class: 'row-btns' }, h('button', { onclick: () => { m.close(); fromDisk(); } }, 'Import from the game… (geometry.json and materials.json)')));
  }

  /** A proposal's files picked from disk: its geometry.json, and its materials.json (and actions.json, editor-wiring.json) with it. */
  async function fromDisk() {
    const files = await pickMany();
    if (!files || !files.length) return;
    const parsed = files.map((f) => { try { return { ...f, data: JSON.parse(f.text) }; } catch { return { ...f, data: null }; } });
    const geo = parsed.find((f) => /geometry/i.test(f.name) && f.data) || parsed.find((f) => f.data && (Array.isArray(f.data.exterior) || Array.isArray(f.data.interior) || Array.isArray(f.data.rooms)));
    if (!geo) { app.status(`No geometry among ${files.map((f) => f.name).join(', ')}: pick a proposal's geometry.json (and its materials.json).`, 'error'); return; }
    const mat = parsed.find((f) => f !== geo && f.data && /material/i.test(f.name)) || parsed.find((f) => f !== geo && f.data && E.proposal.splitMaterials(f.data));
    const kept = {};
    // (by the end of their names: a downloaded copy may be named "glassjack-actions.json", say)
    for (const f of parsed) { const k = KEPT_FILES.find((n) => f.name.toLowerCase().endsWith(n)); if (k && f !== geo && f !== mat) kept[k] = f.data ?? f.text; }
    const label = geo.data.ship && geo.data.ship.name ? geo.data.ship.name : geo.name;
    const r = open(geo.text, mat ? mat.text : null, kept, label);
    if (!r.ok) app.status(`${geo.name} could not be imported: ${r.reason}`, 'error');
    else if (!mat) app.status(`${label} imported without a materials.json: its faces name finishes the design doesn't have (shown as steel). Import again with both files picked to bring them.`, 'error');
  }
  function pickMany() {
    return new Promise((resolve) => {
      const input = h('input', { type: 'file', accept: '.json,application/json', multiple: true, style: { display: 'none' } });
      input.addEventListener('change', async () => {
        const fs = [...(input.files || [])];
        input.remove();
        resolve(await Promise.all(fs.map(async (f) => ({ name: f.name, text: await f.text() }))));
      });
      document.body.append(input);
      input.click();
    });
  }

  /** Every finish in the pack's models: [{ model, finishes }] (each model's materials.json, fetched). */
  async function packFinishes() {
    const list = await pack();
    return Promise.all(list.map(async (it) => {
      const t = await maybe(`${PACK}${it.files}materials.json`);
      let data = null;
      try { data = t ? JSON.parse(t) : null; } catch { data = null; }
      const s = data ? E.proposal.splitMaterials(data) : null;
      return { model: it.name, finishes: s ? s.finishes : {} };
    }));
  }

  return { show, openFolder, fromDisk, packFinishes };
}
