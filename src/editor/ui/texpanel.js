// The Textures tab: the design's own finishes and the texture library (kept in this browser, carried to and from
// files), side by side by a switch. Make, copy, rename and delete finishes; paint one in a pixel painter (its 16×16
// or 32×16 tile zoomed: pencil, fill, picker; the palette's colors edited by hex, added and removed; a tiled preview;
// how many meters a tile spans); apply it to the chosen objects or faces; save a design's finish to the library or
// bring a library finish into the design; bring in the game's own finishes from a ship's materials.json, or every
// finish of Codex's pack at once.
import { h, clear, num, parseNum, download, pickFile, prompt, confirmBox, modal } from './dom.js';
import { fileName } from './drafts.js';

const GAME_SETS = [['latchwing', 'Latchwing'], ['glassjack', 'Glassjack'], ['sounder', 'Sounder'], ['station-concourse', 'Station concourse']];

export function mountTextures(app) {
  const { S, E } = app;
  const T = E.textures;
  const src = () => (S.texSource === 'library' ? S.lib : S.design);
  const srcName = () => (S.texSource === 'library' ? 'the library' : 'this design');
  const editSrc = (label, fn) => (S.texSource === 'library' ? app.editLib(label, () => fn(S.lib)) : app.edit(label, () => fn(S.design)));
  let gameSet = 'latchwing';

  /** A finish's tile drawn into a canvas: tiled n × n (once for a 'fit' face), each texel `px` pixels. */
  function drawTile(canvas, f, { n = 1, px = 2, grid = false } = {}) {
    const { w, h: hh, data } = T.finishPixels(f), reps = f.projection === 'fit' ? 1 : n;
    canvas.width = w * px * reps; canvas.height = hh * px * reps;
    const ctx = canvas.getContext('2d'), tile = document.createElement('canvas');
    tile.width = w; tile.height = hh;
    tile.getContext('2d').putImageData(new ImageData(data, w, hh), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1a2128'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < reps; i++) for (let j = 0; j < reps; j++) ctx.drawImage(tile, i * w * px, j * hh * px, w * px, hh * px);
    if (grid) {
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) { ctx.moveTo(x * px + 0.5, 0); ctx.lineTo(x * px + 0.5, hh * px); }
      for (let y = 0; y <= hh; y++) { ctx.moveTo(0, y * px + 0.5); ctx.lineTo(w * px, y * px + 0.5); }
      ctx.stroke();
    }
  }
  const sec = (title, ...kids) => h('section', { class: 'sec' }, title ? h('h3', {}, title) : null, ...kids);
  const btn = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label);

  function build() {
    const lib = src();
    if (!lib.finishes[S.texId]) S.texId = Object.keys(lib.finishes)[0] || null;
    const f = S.texId ? lib.finishes[S.texId] : null;
    if (f && !(S.texColor in f.palette)) S.texColor = Object.keys(f.palette)[0];
    return [sourceSec(), listSec(lib), f ? applySec() : null, f ? painterSec(f) : null, f ? propsSec(f) : null, fileSec()];
  }

  function sourceSec() {
    return h('div', { class: 'seg wide', role: 'group', 'aria-label': 'Which finishes' },
      h('button', { 'aria-pressed': String(S.texSource === 'design'), onclick: () => { S.texSource = 'design'; S.texId = null; app.refresh(); } }, `This design (${Object.keys(S.design.finishes).length})`),
      h('button', { 'aria-pressed': String(S.texSource === 'library'), onclick: () => { S.texSource = 'library'; S.texId = null; app.refresh(); } }, `Texture library (${Object.keys(S.lib.finishes).length})`));
  }

  function listSec(lib) {
    // how many faces use each finish, counted in one pass (a design of thousands of faces, a library of a hundred finishes)
    const counts = new Map();
    if (S.texSource === 'design') for (const o of [...S.design.objects, ...S.design.prefabs.flatMap((p) => p.objects)]) if (o.mesh) for (const f of o.mesh.faces) counts.set(f.finish, (counts.get(f.finish) || 0) + 1);
    const items = Object.entries(lib.finishes).map(([id, f]) => {
      const c = h('canvas', { class: 'swatch' });
      drawTile(c, f, { n: 2, px: 1 });
      const uses = S.texSource === 'design' ? counts.get(id) || 0 : null;
      return h('button', { class: 'finish' + (id === S.texId ? ' on' : ''), title: `${id}: ${f.label}${uses !== null ? ` · ${uses} face(s)` : ''}`, 'aria-pressed': String(id === S.texId), onclick: () => { S.texId = id; app.refresh(); } },
        c, h('span', { class: 'fid' }, id), uses !== null ? h('small', {}, `${uses}`) : null);
    });
    const id = S.texId;
    return sec(S.texSource === 'library' ? 'Texture library' : "This design's finishes",
      h('div', { class: 'finishes' }, items.length ? items : h('p', { class: 'muted' }, 'None yet.')),
      h('div', { class: 'row-btns' },
        btn('New…', async () => {
          const n = await prompt('New finish', 'Name (letters, digits, _ and -)', 'paint');
          if (n === null) return;
          const color = id && src().finishes[id] ? src().finishes[id].palette[S.texColor] || '#808080' : '#808080';
          const key = editSrc('New finish', (L) => T.addFinish(L, n.trim() || 'finish', T.newFinish({ label: n.trim() || 'New finish', color: color.slice(0, 7) })));
          if (typeof key === 'string') { S.texId = key; app.refresh(); app.status(`New finish ${key} in ${srcName()}: paint it below.`, 'ok'); }
        }),
        btn('Duplicate', () => { const key = editSrc('Duplicate finish', (L) => T.duplicateFinish(L, id)); if (typeof key === 'string') { S.texId = key; app.refresh(); } }, { disabled: !id }),
        btn('Rename…', async () => {
          const n = await prompt('Rename finish', S.texSource === 'design' ? 'New name (the faces using it follow)' : 'New name', id);
          if (n === null || n === id) return;
          const r = editSrc('Rename finish', (L) => T.renameFinish(L, id, n.trim()));
          if (r && r.ok) { S.texId = n.trim(); if (S.addFinish === id) S.addFinish = S.texId; app.refresh(); }
        }, { disabled: !id }),
        btn('Delete', async () => {
          const L = src(), uses = S.texSource === 'design' ? E.design.finishUses(S.design, id).length : 0, others = Object.keys(L.finishes).filter((k) => k !== id);
          if (!others.length && S.texSource === 'design') { app.status('A design keeps at least one finish.', 'error'); return; }
          if (uses) {
            const pick = h('select', {}, others.map((k) => h('option', { value: k }, k)));
            modal('Delete finish', [h('p', {}, `${uses} face(s) use ${id}. Which finish should they get instead?`), pick], [
              { label: 'Cancel' },
              { label: 'Delete', danger: true, onclick: () => { editSrc('Delete finish', (L2) => T.deleteFinish(L2, id, { replaceWith: pick.value })); } },
            ]);
            return;
          }
          if (await confirmBox('Delete finish', `Delete ${id} from ${srcName()}?`, 'Delete', { danger: true })) editSrc('Delete finish', (L2) => T.deleteFinish(L2, id));
        }, { disabled: !id, class: 'danger' }),
        S.texSource === 'design'
          ? btn('Save to library', () => {
            const r = app.editLib('Save finish to library', (L) => T.copyFinishes(S.design, L, [id]));
            if (r) app.status(r.skipped.length ? `${id} is in the library already, the same.` : r.renamed[id] ? `Saved to the library as ${r.renamed[id]} (${id} there is different).` : `Saved ${id} to the texture library.`, 'ok');
          }, { disabled: !id, title: 'Copy this finish into the texture library (kept in this browser, exported as a file)' })
          : btn('Use in this design', () => {
            const r = app.edit('Bring finish into design', (d) => T.copyFinishes(S.lib, d, [id]));
            if (r) app.status(r.skipped.length ? `The design has ${id} already, the same.` : r.renamed[id] ? `Brought in as ${r.renamed[id]} (the design's ${id} is different).` : `${id} is in the design's finishes now.`, 'ok');
          }, { disabled: !id, title: "Copy this finish into the design's finishes" })));
  }

  /** The finish's name in the design (a library finish copied in first): inside an edit. */
  function designFinish(d) {
    if (S.texSource === 'design') return S.texId;
    const r = T.copyFinishes(S.lib, d, [S.texId]);
    return r.renamed[S.texId] || S.texId;
  }
  /** Every part a choice covers: a part itself; a group's parts (a prefab copy's are the prefab's, so not here). */
  function partsOf(ids) {
    const out = new Set();
    for (const id of ids) for (const k of [id, ...E.design.descendantsOf(S.design, id, app.o)]) if (E.design.getObject(S.design, k, app.o).mesh) out.add(k);
    return [...out];
  }
  function applySec() {
    const nFaces = S.faces.length, parts = partsOf(S.sel);
    return sec('Apply',
      h('div', { class: 'row-btns' },
        btn(`To ${parts.length} chosen part(s)`, () => {
          let used;
          const r = app.edit('Apply finish', (d) => { used = designFinish(d); for (const id of parts) E.design.setObjectFinish(d, id, used, app.o); return { ok: true }; });
          if (r && r.ok) app.status(`${used} on every face of ${parts.length} part(s).`, 'ok');
        }, { disabled: !parts.length, class: 'primary' }),
        btn(`To ${nFaces} chosen face(s)`, () => {
          let used;
          const byObj = new Map();
          for (const f of S.faces) { if (!byObj.has(f.object)) byObj.set(f.object, []); byObj.get(f.object).push(f.face); }
          const r = app.edit('Apply finish to faces', (d) => { used = designFinish(d); for (const [id, fs] of byObj) { const x = E.design.setFaceFinish(d, id, fs, used, app.o); if (!x.ok) return x; } return { ok: true }; });
          if (r && r.ok) app.status(`${used} on ${nFaces} face(s).`, 'ok');
        }, { disabled: !nFaces, class: 'primary' }),
        S.mode !== 'face' ? btn('Pick faces', () => app.setMode('face'), { title: 'Pick → Faces (key 2), then click faces in the view' }) : null),
      S.sel.some((id) => E.design.getObject(S.design, id, app.o).prefab) ? h('small', { class: 'muted' }, "A prefab copy's faces are the prefab's: edit the prefab to paint them.") : null,
      S.texSource === 'library' ? h('small', { class: 'muted' }, 'A library finish is copied into the design as it is applied.') : null);
  }

  function painterSec(f) {
    const { w, h: hh } = T.tileSize(f), px = Math.max(6, Math.floor(Math.min(300 / w, 300 / hh)));
    const canvas = h('canvas', { class: 'painter', title: 'Left: paint with the tool · right: pick the color' });
    const preview = h('canvas', { class: 'tiled' });
    const redraw = () => { drawTile(canvas, f, { px, grid: true }); drawTile(preview, f, { n: 3, px: f.projection === 'fit' ? 5 : 4 }); };
    redraw();
    let stroke = false;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [Math.floor(((e.clientX - r.left) / r.width) * w), Math.floor(((e.clientY - r.top) / r.height) * hh)]; };
    const live = () => { redraw(); if (S.texSource === 'design') { S.version++; app.viewport.invalidate(); } };
    const paint = (x, y, first) => {
      if (x < 0 || y < 0 || x >= w || y >= hh) return;
      const fin = src().finishes[S.texId];
      if (S.texTool === 'picker') { S.texColor = T.getPixel(fin, x, y); return; }
      if (S.texTool === 'fill') { if (first) T.fill(fin, x, y, S.texColor, { contiguous: S.texContiguous }); }
      else if (T.getPixel(fin, x, y) !== S.texColor) T.setPixel(fin, x, y, S.texColor);
      live();
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = at(e);
      if (e.button === 2) { S.texColor = T.getPixel(src().finishes[S.texId], x, y); app.refresh(); return; }
      canvas.setPointerCapture(e.pointerId);
      if (S.texTool === 'picker') { paint(x, y, true); app.refresh(); return; }
      app.undo.begin(S.texSource === 'library' ? 'library' : 'design', S.texTool === 'fill' ? 'Fill' : 'Paint');
      stroke = true;
      paint(x, y, true);
    });
    canvas.addEventListener('pointermove', (e) => { if (stroke && S.texTool === 'pencil') { const [x, y] = at(e); paint(x, y, false); } });
    const endStroke = () => { if (!stroke) return; stroke = false; app.undo.end(); if (S.texSource === 'library') app.libChanged(); else app.changed(); };
    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    const counts = T.colorCounts(f);
    const palette = Object.entries(f.palette).map(([ch, hex]) => h('div', { class: 'pal' + (ch === S.texColor ? ' on' : '') },
      h('button', { class: 'chip', style: { background: hex.slice(0, 7) }, title: `Paint with ${hex} (${ch})`, 'aria-pressed': String(ch === S.texColor), onclick: () => { S.texColor = ch; app.refresh(); } }),
      h('input', { type: 'color', value: hex.slice(0, 7), title: 'Change this color (every pixel of it)', onchange: (e) => editSrc('Change color', (L) => T.setPaletteColor(L.finishes[S.texId], ch, e.target.value + (hex.length === 9 ? hex.slice(7) : ''))) }),
      h('input', { type: 'text', class: 'hex', 'data-k': `pal-${S.texId}-${ch}`, value: hex, spellcheck: 'false', onchange: (e) => { const v = e.target.value.trim(); if (!/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v)) { app.status('A color is #rrggbb.', 'error'); app.refresh(); return; } editSrc('Change color', (L) => T.setPaletteColor(L.finishes[S.texId], ch, v)); } }),
      h('small', { class: 'muted', title: 'pixels of this color' }, String(counts[ch] || 0)),
      h('button', { class: 'small danger', title: `Remove this color (its pixels take ${ch === S.texColor ? 'the first other color' : 'the color you paint with'})`, disabled: Object.keys(f.palette).length < 2, onclick: () => {
        const to = ch !== S.texColor ? S.texColor : Object.keys(f.palette).find((k) => k !== ch);
        editSrc('Remove color', (L) => T.removePaletteColor(L.finishes[S.texId], ch, to));
      } }, '×')));
    const addColor = h('input', { type: 'color', value: '#c08040', title: 'A new color' });
    return sec(`Paint ${S.texId} (${w}×${hh})`,
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Paint tool' }, [['pencil', '✎ Pencil'], ['fill', '▧ Fill'], ['picker', '⌖ Picker']].map(([k, l]) => h('button', { 'aria-pressed': String(S.texTool === k), onclick: () => { S.texTool = k; app.refresh(); } }, l))),
      S.texTool === 'fill' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.texContiguous, onchange: (e) => { S.texContiguous = e.target.checked; } }), 'Only the touching area (off: every pixel of that color)') : null,
      h('div', { class: 'paint-row' }, canvas, h('div', { class: 'stack' }, h('small', { class: 'muted' }, f.projection === 'fit' ? 'Laid once across its face:' : `Tiled, ${num(f.tileMeters ?? 1)} m a tile:`), preview)),
      h('h4', {}, 'Palette'),
      h('div', { class: 'palette' }, palette),
      h('div', { class: 'row-btns' }, addColor, btn('+ Add color', () => {
        let ch = null;
        editSrc('Add color', (L) => { ch = T.addPaletteColor(L.finishes[S.texId], addColor.value); });
        if (ch) { S.texColor = ch; app.refresh(); }
      })));
  }

  function propsSec(f) {
    const set = (label, props) => editSrc(label, (L) => T.setFinishProps(L.finishes[S.texId], props));
    const problems = T.validateFinish(f);
    return sec('Finish',
      h('label', { class: 'field' }, h('span', {}, 'Label'), h('input', { type: 'text', 'data-k': `fp-${S.texId}-label`, value: f.label, onchange: (e) => set('Finish label', { label: e.target.value }) })),
      h('div', { class: 'row' },
        h('label', { class: 'field' }, h('span', {}, 'A tile spans (m)'), h('input', { type: 'text', inputmode: 'decimal', class: 'w5', 'data-k': `fp-${S.texId}-tm`, value: num(f.tileMeters ?? 1), disabled: f.projection === 'fit', onchange: (e) => { const n = parseNum(e.target.value); if (!(n > 0)) { app.status('A tile spans more than zero meters.', 'error'); app.refresh(); return; } set('Tile size', { tileMeters: n }); } })),
        h('label', { class: 'field' }, h('span', {}, 'Laid'), h('select', { 'data-k': `fp-${S.texId}-proj`, onchange: (e) => set('Projection', { projection: e.target.value === 'fit' ? 'fit' : null }) },
          h('option', { value: 'tile', selected: f.projection !== 'fit' }, 'by the meter (16×16)'), h('option', { value: 'fit', selected: f.projection === 'fit' }, 'once across a face (32×16)')))),
      h('div', { class: 'row' },
        h('label', { class: 'field' }, h('span', {}, `Glow ${num(f.emissive || 0, 2)}`), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: f.emissive || 0, onchange: (e) => set('Glow', { emissive: Number(e.target.value) || null }) })),
        h('label', { class: 'field' }, h('span', {}, `See-through ${f.alpha !== undefined ? num(f.alpha, 2) : 'no'}`), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: f.alpha ?? 1, onchange: (e) => { const v = Number(e.target.value); set('Glass', { alpha: v >= 1 ? null : v }); } }))),
      h('small', { class: 'muted' }, 'Over half glow: drawn as a lamp, flat in its color. Under 1 see-through: glass, a tint over what\'s beyond (as the game draws them).'),
      problems.length ? h('ul', { class: 'warn' }, problems.map((p) => h('li', {}, p))) : null);
  }

  function fileSec() {
    return sec('Library file',
      h('p', { class: 'muted' }, `The texture library is kept in this browser${app.store.persistent ? '' : ' (not now: storage is off)'}. Export it to a file to keep it or take it elsewhere; import merges (a clashing name gets a new one).`),
      h('div', { class: 'row-btns' },
        btn('Export library', () => { download(fileName('texture-library', '.json'), T.exportLibrary(S.lib)); app.status(`Exported the texture library: ${Object.keys(S.lib.finishes).length} finish(es).`, 'ok'); }, { class: 'primary' }),
        btn('Import library…', async () => {
          const file = await pickFile();
          if (!file) return;
          const r = app.editLib('Import library', (L) => T.importLibrary(L, file.text));
          if (r && r.ok) { S.texSource = 'library'; app.status(`From ${file.name}: ${r.added.length} added${Object.keys(r.renamed).length ? `, renamed ${Object.entries(r.renamed).map(([a, b]) => `${a}→${b}`).join(', ')}` : ''}, ${r.skipped.length} already there${r.rejected.length ? `, ${r.rejected.length} unsound left out` : ''}.`, 'ok'); app.refresh(); }
        })),
      h('div', { class: 'row-btns' },
        h('select', { 'aria-label': "The game's finishes from", onchange: (e) => { gameSet = e.target.value; } }, GAME_SETS.map(([k, l]) => h('option', { value: k, selected: k === gameSet }, l))),
        btn("Import the game's finishes", async () => {
          let text;
          try { const res = await fetch(`../proposals/${gameSet}/materials.json`); if (!res.ok) throw new Error(`${res.status}`); text = await res.text(); } catch (e) { app.status(`Could not read proposals/${gameSet}/materials.json (${e.message}).`, 'error'); return; }
          const r = app.editLib("Import the game's finishes", (L) => T.importGameFinishes(L, text));
          if (r && r.ok) { S.texSource = 'library'; app.status(`The ${gameSet} finishes copied into the library: ${r.added.length} added, ${r.skipped.length} already there${Object.keys(r.renamed).length ? `, ${Object.keys(r.renamed).length} renamed` : ''}. The game's file is untouched.`, 'ok'); app.refresh(); }
        }, { title: 'Copies them into the texture library; the game\'s file is not changed' })),
      h('div', { class: 'row-btns' },
        btn("Add the pack's finishes", async () => { const r = await app.addPackFinishes(); if (r) app.refresh(); }, { title: "Every finish of Codex's pack (proposals/codex-editor-assets/, its fourteen models' materials.json) into the texture library: one already there the same isn't doubled, a different one of a taken name is kept under a new name" })));
  }

  return { build };
}
