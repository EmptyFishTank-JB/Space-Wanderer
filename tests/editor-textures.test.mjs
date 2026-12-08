// The editor's textures (src/editor/textures.js): finishes in exactly the game's format, a library of them to add,
// copy, rename and delete, pixels and palettes edited, checked, exported to a file and imported elsewhere, and the
// game's own finishes brought in untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../src/editor/textures.js';
import { createDesign, addPrimitive, getObject } from '../src/editor/design.js';
import { materialSet, uvsOf } from '../src/ships/materials.js';

const latchwing = () => fs.readFileSync(new URL('../proposals/latchwing/materials.json', import.meta.url), 'utf8');

test("a new finish is the game's own shape: 16 rows of 16, or 32 wide laid once across its face", () => {
  const f = T.newFinish({ label: 'Hull blue', color: '#335577', tileMeters: 1.2 });
  assert.deepEqual(Object.keys(f), ['label', 'tileMeters', 'palette', 'tile']);
  assert.equal(f.tile.length, 16);
  assert.ok(f.tile.every((r) => r === '.'.repeat(16)));
  assert.deepEqual(T.validateFinish(f), []);
  const fit = T.newFinish({ projection: 'fit', emissive: 0.7 });
  assert.equal(fit.tile[0].length, 32);
  assert.equal(fit.projection, 'fit');
  assert.deepEqual(T.validateFinish(fit), []);
  // the game expands it as it does its own
  const set = materialSet({ blue: f, screen: fit });
  assert.equal(set.byId.blue.tex.w, 16);
  assert.deepEqual(set.byId.blue.avg, [0x33, 0x55, 0x77]);
  assert.equal(set.byId.screen.fit, true);
  assert.equal(set.byId.screen.glow, 0.7);
  assert.equal(uvsOf({ pts: [[0, 0, 0], [1.2, 0, 0], [1.2, 1.2, 0]] }, set.byId.blue)[1][0], 16);
});

test("a library: add, copy, rename and delete; a design's faces follow a rename and need a stand-in for a delete", () => {
  const lib = T.createLibrary();
  assert.equal(lib.kind, 'texture-library');
  const a = T.addFinish(lib, 'plate', T.newFinish());
  assert.equal(T.addFinish(lib, 'plate', T.newFinish({ color: '#000000' })), 'plate_2');
  const c = T.duplicateFinish(lib, a);
  assert.equal(c, 'plate_copy');
  assert.equal(lib.finishes[c].label, 'New finish (copy)');
  assert.ok(T.renameFinish(lib, c, 'armor').ok);
  assert.deepEqual(Object.keys(lib.finishes), ['plate', 'plate_2', 'armor']);
  assert.match(T.renameFinish(lib, 'armor', 'plate').reason, /taken/);
  assert.match(T.renameFinish(lib, 'armor', 'has space').reason, /letters, digits/);
  assert.ok(T.deleteFinish(lib, 'plate_2').ok);
  // on a design: its faces follow
  const d = createDesign(), id = addPrimitive(d, 'box', {}, { finish: 'steel' });
  assert.ok(T.renameFinish(d, 'steel', 'hull').ok);
  assert.ok(getObject(d, id).mesh.faces.every((f) => f.finish === 'hull'));
  assert.match(T.deleteFinish(d, 'hull').reason, /6 face\(s\) use hull/);
  T.addFinish(d, 'other', T.newFinish());
  assert.ok(T.deleteFinish(d, 'hull', { replaceWith: 'other' }).ok);
  assert.ok(getObject(d, id).mesh.faces.every((f) => f.finish === 'other'));
});

test('pixels and palette: set, paint, fill, recolor, add and remove a color (its pixels given another)', () => {
  const f = T.newFinish({ color: '#808080' });
  T.setPixel(f, 2, 3, '.');
  const red = T.paintPixel(f, 5, 5, '#ff0000');
  assert.equal(f.palette[red], '#ff0000');
  assert.equal(T.getPixel(f, 5, 5), red);
  assert.equal(T.paintPixel(f, 6, 5, '#FF0000'), red, 'the same color, the same character');
  assert.throws(() => T.setPixel(f, 16, 0, '.'), /no pixel/);
  assert.throws(() => T.setPixel(f, 0, 0, 'Q'), /no color Q/);
  // a stripe of a third color across row 8 splits the tile in two
  const k = T.addPaletteColor(f, '#000000');
  for (let x = 0; x < 16; x++) T.setPixel(f, x, 8, k);
  assert.equal(T.fill(f, 0, 0, k), 16 * 8 - 2, 'the gray above the stripe (less the two red)');
  assert.equal(T.getPixel(f, 0, 12), '.');
  assert.equal(T.fill(f, 0, 12, red, { contiguous: false }), 16 * 7);
  assert.deepEqual(T.colorCounts(f), { '.': 0, [red]: 16 * 7 + 2, [k]: 16 * 9 - 2 });
  T.setPaletteColor(f, red, '#00ff00');
  assert.equal(f.palette[red], '#00ff00');
  assert.ok(T.removePaletteColor(f, red, k).ok);
  assert.ok(!(red in f.palette));
  assert.ok(f.tile.every((r) => !r.includes(red)));
  assert.match(T.removePaletteColor(f, k, k).reason, /another color/);
  assert.ok(T.removePaletteColor(f, '.', k).ok);
  assert.match(T.removePaletteColor(f, k, '.').reason, /no color|at least one/);
  assert.deepEqual(T.validateFinish(f), []);
  // label, tile size, projection, glow, glass
  T.setFinishProps(f, { label: 'Black', tileMeters: 0.5, emissive: 0.2, alpha: 0.4 });
  T.setProjection(f, 'fit');
  assert.equal(f.tile[0].length, 32);
  assert.deepEqual(T.validateFinish(f), []);
  T.setFinishProps(f, { projection: null, emissive: null });
  assert.equal(f.tile[0].length, 16);
  assert.equal(f.emissive, undefined);
  assert.throws(() => T.setFinishProps(f, { alpha: 2 }), /between 0 and 1/);
});

test('checking a finish finds what the game could not read', () => {
  const good = T.newFinish();
  const bad = (change) => T.validateFinish({ ...JSON.parse(JSON.stringify(good)), ...change });
  assert.match(bad({ tile: good.tile.slice(0, 15) }).join(), /rows/);
  assert.match(bad({ tile: [...good.tile.slice(1), '.'.repeat(15)] }).join(), /same length/);
  assert.match(bad({ tile: ['Z'.repeat(16), ...good.tile.slice(1)] }).join(), /not in the palette: Z/);
  assert.match(bad({ palette: { '.': 'gray' } }).join(), /not #rrggbb/);
  assert.match(bad({ palette: { '..': '#000000' } }).join(), /not one character/);
  assert.match(bad({ tileMeters: 0 }).join(), /tileMeters/);
  assert.match(bad({ emissive: 3 }).join(), /emissive/);
  assert.match(bad({ projection: 'wrap' }).join(), /projection/);
  assert.match(bad({ shiny: true }).join(), /doesn't read: shiny/);
  const lib = T.createLibrary({ ok: good, 'bad name': good });
  assert.deepEqual(T.validateLibrary(lib).problems.map((p) => p.id), ['bad name']);
});

test('the library exported as a file and imported elsewhere: merged, a clashing name renamed, the same skipped', () => {
  const lib = T.createLibrary();
  T.addFinish(lib, 'hull', T.newFinish({ color: '#224466' }));
  T.addFinish(lib, 'glow', T.newFinish({ color: '#ffcc00', emissive: 0.9 }));
  const text = T.exportLibrary(lib);
  const data = JSON.parse(text);
  assert.deepEqual(Object.keys(data), ['schema', 'kind', 'finishes']);
  assert.equal(data.kind, 'texture-library');
  const other = T.createLibrary();
  T.addFinish(other, 'hull', T.newFinish({ color: '#000000' }));
  const r = T.importLibrary(other, text);
  assert.ok(r.ok);
  assert.deepEqual(r.added, ['hull_2', 'glow']);
  assert.deepEqual(r.renamed, { hull: 'hull_2' });
  assert.deepEqual(other.finishes.hull_2, lib.finishes.hull);
  const again = T.importLibrary(other, text);
  assert.deepEqual(again.skipped, ['glow']);
  assert.deepEqual(again.added, ['hull_3'], 'the clash is renamed again; glow is the same and skipped');
  // just one finish out
  assert.deepEqual(Object.keys(JSON.parse(T.exportLibrary(lib, ['glow'])).finishes), ['glow']);
  // refused: not JSON, not a library, from a newer editor; unsound finishes left out with their problems
  assert.match(T.importLibrary(other, '{oops').reason, /not JSON/);
  assert.match(T.importLibrary(other, '{"kind":"design"}').reason, /not a texture library/);
  assert.match(T.importLibrary(other, JSON.stringify({ ...data, schema: 9 })).reason, /newer editor/);
  const broken = T.importLibrary(T.createLibrary(), JSON.stringify({ ...data, finishes: { x: { label: 'x' } } }));
  assert.equal(broken.rejected[0].id, 'x');
  assert.deepEqual(broken.added, []);
});

test("the game's own finishes brought in from a materials.json: copied exactly, the source untouched", () => {
  const text = latchwing(), source = JSON.parse(text), lib = T.createLibrary();
  const r = T.importGameFinishes(lib, source);
  assert.ok(r.ok);
  assert.equal(r.added.length, Object.keys(source.materials).length);
  assert.deepEqual(lib.finishes, source.materials);
  assert.ok(T.validateLibrary(lib).ok);
  // edits to the copies leave the source as it was
  T.paintPixel(lib.finishes.teal, 0, 0, '#ffffff');
  assert.equal(JSON.stringify(source), JSON.stringify(JSON.parse(text)));
  // the other ships' files too (64×32 'fit' combiners with see-through pixels, the concourse's 8×8 tiles)
  for (const id of ['glassjack', 'sounder', 'station-concourse']) {
    const other = T.createLibrary(), got = T.importGameFinishes(other, fs.readFileSync(new URL(`../proposals/${id}/materials.json`, import.meta.url), 'utf8'));
    assert.ok(got.ok && !got.rejected.length, id);
    assert.ok(T.validateLibrary(other).ok, id);
  }
  assert.match(T.importGameFinishes(lib, '[1, 2]').reason, /not a materials file/);
});

test('for drawing: the tile as RGBA pixels, and its average color as the game shows it far off', () => {
  const f = T.newFinish({ color: '#102030' });
  const k = T.addPaletteColor(f, '#ffffff');
  for (let x = 0; x < 16; x++) for (let y = 0; y < 8; y++) T.setPixel(f, x, y, k);
  const px = T.finishPixels(f);
  assert.equal(px.w, 16);
  assert.equal(px.data.length, 16 * 16 * 4);
  assert.deepEqual([...px.data.slice(0, 4)], [255, 255, 255, 255]);
  assert.deepEqual([...px.data.slice(16 * 15 * 4, 16 * 15 * 4 + 4)], [0x10, 0x20, 0x30, 255]);
  assert.equal(T.averageColor(f), '#889098'); // half white, half #102030: (16 + 255) / 2, (32 + 255) / 2, (48 + 255) / 2, rounded
  assert.deepEqual(materialSet({ f }).byId.f.avg, [0x88, 0x90, 0x98]);
});
