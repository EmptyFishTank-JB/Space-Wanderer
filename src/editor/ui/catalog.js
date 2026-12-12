// The Catalog: one click opens any of the models in Codex's pack (proposals/codex-editor-assets/, listed by its
// catalog.json) or one of the game's own ship proposals (proposals/<id>/, Spar's own format too), fetched from the page's
// own server and brought in by the editor's core (src/editor/proposal.js) as a new design, the one open before kept; or a
// proposal's files picked from disk (Import from the game). Above them, the Game assets: every 3D thing the game builds
// in code (src/editor/gameassets.js reads them from the game's own modules, loaded when the Catalog is first opened),
// each opened as an editable copy of it (editing it changes nothing in the game). The pack's finishes are fetched here
// too, for the texture library. How long the files took, the import, and the first drawing are measured and said.
import { h, clear, modal } from './dom.js';

export const PACK = '../proposals/codex-editor-assets/';
/** The game's own proposals in the shape the editor reads (a geometry.json and a materials.json). */
export const GAME = [
  { id: 'latchwing', name: 'Latchwing', type: 'ship', keep: ['actions.json'] },
  { id: 'glassjack', name: 'Glassjack', type: 'ship', keep: ['actions.json'] },
  { id: 'sounder', name: 'Sounder', type: 'ship', keep: ['actions.json'] },
  { id: 'station-concourse', name: 'Lantern Crown concourse (the game\'s rooms)', type: 'station', keep: ['actions.json', 'bindings.json', 'station.json'] },
  // (spar.json is its own format, not a geometry.json: src/editor/spar.js reads it as rooms and fittings)
  { id: 'spar', name: 'Spar (keel runner: rooms and modules)', type: 'ship', spar: true },
];
/**
 * The files beside a proposal's geometry that are kept with it and written back: every one of these names a folder
 * has (each entry of the lists above says which its folder has, so nothing is asked of the server that isn't there; a
 * file picked from disk is kept under its own name whatever it is called).
 */
export const KEPT_FILES = ['actions.json', 'editor-wiring.json', 'project.json', 'bindings.json', 'station.json', 'spar.json'];
/** What each model of Codex's pack has beside its geometry and materials. */
const PACK_FILES = ['actions.json', 'editor-wiring.json', 'project.json'];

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
  async function openFolder(folder, label, keep = KEPT_FILES, from = '') {
    const t0 = performance.now();
    let g, m;
    try { [g, m] = await Promise.all([text(`${folder}geometry.json`), maybe(`${folder}materials.json`)]); } catch (e) { return { ok: false, reason: `could not read its files (${e.message})` }; }
    const files = {};
    for (const [name, t] of await Promise.all(keep.map(async (f) => [f, await maybe(`${folder}${f}`)]))) {
      if (t === null) continue;
      try { files[name] = JSON.parse(t); } catch { files[name] = t; }
    }
    const t1 = performance.now();
    return open(g, m, files, label, { fetch: t1 - t0, t1, from });
  }
  /** A proposal in the spar.json format (its own: volumes, openings, modules), read as rooms and fittings. */
  async function openSpar(folder, label) {
    const t0 = performance.now();
    let t;
    try { t = await text(`${folder}spar.json`); } catch (e) { return { ok: false, reason: `could not read its file (${e.message})` }; }
    const t1 = performance.now();
    let r;
    try { r = E.spar.sparProposal(JSON.parse(t)); } catch (e) { return { ok: false, reason: e.message }; }
    if (!r.ok) return r;
    return open(r.geometry, r.materials, { 'spar.json': JSON.parse(t) }, label, { fetch: t1 - t0, t1, from: " · game proposal" });
  }
  /** The import itself, and the design opened. */
  function open(g, m, files, label, { fetch = 0, t1 = performance.now(), from = '' } = {}) {
    let r;
    // (named for where it came from, so File → Open tells a Codex pack model from the game's own of the same ship)
    try { r = E.proposal.importProposal(g, { materials: m, files, name: `${label}${from}` }); } catch (e) { return { ok: false, reason: e.message }; }
    if (!r.ok) return r;
    const t2 = performance.now();
    app.openImported(r.design, { label: `${label}${from}`, report: r.report, ms: { fetch, import: t2 - t1 }, materials: m !== null && m !== undefined });
    return { ok: true, report: r.report, ms: { fetch, import: t2 - t1 } };
  }

  // ───── the game's own meshes (src/editor/gameassets.js, read from the game's code when first asked for) ─────
  let assets = null, ctx = null;
  /** The game-assets module, loaded once, and what it reads from files (the survey ship's data/ship3d.json). */
  async function gameAssets() {
    if (!assets) assets = await import('../gameassets.js');
    return assets;
  }
  async function context(variant) {
    if (!ctx) ctx = {};
    if (variant.needs === 'ship3d' && !ctx.ship3d) ctx.ship3d = JSON.parse(await text('../data/ship3d.json'));
    return ctx;
  }
  /** One variant of a game asset built and opened as a new design (a copy: the game is not changed). */
  async function openAsset(variant) {
    const t0 = performance.now();
    let GA, c;
    try { GA = await gameAssets(); c = await context(variant); } catch (e) { return { ok: false, reason: `could not read the game's code or data (${e.message})` }; }
    const t1 = performance.now(), r = GA.buildAsset(variant, c);
    if (!r.ok) return r;
    const t2 = performance.now(), label = `${variant.name} · copy of the game's`;
    r.design.name = label;
    app.openImported(r.design, { label, report: r.report, ms: { fetch: t1 - t0, import: t2 - t1 }, materials: true, note: "This is a copy of the game's model: editing it does not change the game." });
    return { ok: true, report: r.report };
  }

  async function show() {
    const body = h('div', { class: 'catalog' }, h('p', { class: 'muted' }, 'Reading the catalog…'));
    const m = modal('Catalog', [body], [{ label: 'Close' }], { wide: true });
    let list;
    try { list = await pack(); } catch (e) { list = []; body.prepend(h('p', { class: 'warn' }, `Codex's pack could not be read (${e.message}); serve the repository's root and open editor/index.html from it.`)); }
    const go = async (folder, label, btn, keep, from, spar) => {
      btn.disabled = true;
      btn.classList.add('busy');
      app.status(`Opening ${label}…`, 'info');
      const r = spar ? await openSpar(folder, label) : await openFolder(folder, label, keep, from);
      btn.disabled = false;
      btn.classList.remove('busy');
      if (!r.ok) { app.status(`${label} could not be opened: ${r.reason}`, 'error'); return; }
      m.close();
    };
    const card = (folder, label, sub, counts, keep = KEPT_FILES, from = '', spar = false) => {
      const btn = h('button', { class: 'cat-item', title: `Open ${label} as a new design (the one open now is kept)`, onclick: () => go(folder, label, btn, keep, from, spar) },
        h('strong', {}, label), h('small', {}, sub), counts ? h('small', { class: 'muted' }, counts) : null);
      return btn;
    };
    const groups = new Map();
    for (const it of list) { if (!groups.has(it.group)) groups.set(it.group, []); groups.get(it.group).push(it); }
    // the game's assets: a section for each kind, a card for each, a button for each variant
    const assetBox = h('div', { class: 'cat-assets' }, h('p', { class: 'muted' }, 'Reading the game\'s code…'));
    const filter = h('input', { type: 'search', placeholder: 'Find a game asset (a ship, a station, a creature…)', 'aria-label': 'Find a game asset', class: 'cat-filter' });
    clear(body,
      h('p', { class: 'muted' }, 'One click opens a model as a new design; the design open now is kept in Open. Rooms, doors, windows, interactions, actions and wiring come along untouched and go back out with Export for the game.'),
      h('h3', {}, "Game assets: every 3D thing the game builds"),
      h('p', {}, 'Every ship, station, aerostat, vehicle, creature and object the game builds in code, opened here as a copy you can edit. ', h('strong', {}, 'Editing a copy does not change the game'), ': the game never reads the editor\'s files, and the copies are made fresh from the game\'s code each time. Each is in meters, turned into the editor\'s frame (+X fore, +Y to port), plain colors as plain-color finishes, lamps glowing and glass see-through.'),
      filter, assetBox,
      h('h3', {}, `Codex's pack (${list.length})`),
      ...[...groups].map(([g, items]) => h('div', { class: 'cat-group' }, h('h4', {}, g),
        h('div', { class: 'cat-grid' }, items.map((it) => card(`${PACK}${it.files}`, it.name, it.type, `${it.rooms} room(s) · ${it.exteriorParts} exterior, ${it.interiorParts} interior records`, PACK_FILES, " · Codex's pack"))))),
      h('h3', {}, "The game's proposals (proposals/)"),
      h('div', { class: 'cat-grid' }, GAME.map((it) => card(`../proposals/${it.id}/`, it.name, it.type, `proposals/${it.id}/`, it.keep || KEPT_FILES, ' · game proposal', !!it.spar))),
      h('h3', {}, 'From disk'),
      h('div', { class: 'row-btns' }, h('button', { onclick: () => { m.close(); fromDisk(); } }, 'Import from the game… (geometry.json and materials.json)')));
    try {
      const GA = await gameAssets(), cards = [];
      const busy = (b, on) => { b.disabled = on; b.classList.toggle('busy', on); };
      const openIt = async (v, btn) => {
        busy(btn, true);
        app.status(`Opening ${v.name}…`, 'info');
        const r = await openAsset(v);
        busy(btn, false);
        if (!r.ok) { app.status(`${v.name} could not be opened: ${r.reason}`, 'error'); return; }
        m.close();
      };
      const kids = [];
      for (const grp of GA.GROUPS) {
        const fams = GA.gameAssets().filter((e) => e.group === grp);
        if (!fams.length) continue;
        const sections = new Map();
        for (const f of fams) { if (!sections.has(f.section)) sections.set(f.section, []); sections.get(f.section).push(f); }
        const gEl = h('div', { class: 'cat-group' }, h('h4', {}, `${grp} (${fams.length})`));
        for (const [sec, items] of sections) {
          const grid = h('div', { class: 'cat-grid' });
          for (const f of items) {
            const variants = f.variants.map((v) => ({ ...v, family: f.id, name: f.variants.length > 1 ? `${f.name}: ${v.label}` : f.name, from: f.from }));
            let el;
            if (variants.length === 1) {
              el = h('button', { class: 'cat-item', title: `${f.text}\n\nFrom ${f.from}. Opens a copy as a new design.`, onclick: () => openIt(variants[0], el) }, h('strong', {}, f.name), h('small', {}, f.text.length > 120 ? `${f.text.slice(0, 117)}…` : f.text));
            } else {
              el = h('div', { class: 'cat-item cat-family', title: `${f.text}\n\nFrom ${f.from}.` }, h('strong', {}, f.name), h('small', {}, f.text.length > 120 ? `${f.text.slice(0, 117)}…` : f.text),
                h('span', { class: 'cat-variants' }, variants.map((v) => { const b = h('button', { class: 'cat-variant', title: `Open ${v.name} as a new design (a copy)`, onclick: () => openIt(v, b) }, v.label); return b; })));
            }
            el.dataset.find = `${f.name} ${f.text} ${f.variants.map((v) => v.label).join(' ')} ${f.section} ${grp}`.toLowerCase();
            cards.push(el);
            grid.append(el);
          }
          gEl.append(h('h5', {}, sec), grid);
        }
        kids.push(gEl);
      }
      clear(assetBox, ...kids);
      filter.addEventListener('input', () => {
        const q = filter.value.trim().toLowerCase();
        for (const c of cards) c.hidden = !!q && !c.dataset.find.includes(q);
      });
    } catch (e) {
      clear(assetBox, h('p', { class: 'warn' }, `The game's assets could not be listed (${e.message}). Serve the repository's root and open editor/index.html from it.`));
    }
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
    // every other file picked is kept with the design and written back, by its own name (a downloaded copy named
    // "glassjack-actions.json" is the proposal's actions.json)
    for (const f of parsed) {
      if (f === geo || f === mat) continue;
      const k = KEPT_FILES.find((n) => f.name.toLowerCase().endsWith(n)) || f.name;
      if (f.data !== null || f.text) kept[k] = f.data ?? f.text;
    }
    const label = geo.data.ship && geo.data.ship.name ? geo.data.ship.name : geo.name;
    // (without a materials.json the page's own message, the one the opening says, tells it: nothing here to be overwritten)
    const r = open(geo.text, mat ? mat.text : null, kept, label, { from: ' · from disk' });
    if (!r.ok) app.status(`${geo.name} could not be imported: ${r.reason}`, 'error');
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
