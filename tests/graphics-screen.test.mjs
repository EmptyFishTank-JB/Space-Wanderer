// The pause menu's GRAPHICS and OPTIONS screens (src/flight/panels.js): their rows by id (the keys act on the id, not
// a place in a list), the GRAPHICS screen with every setting, the preset first, a row on what a browser can't do, all
// on the 320×180 panel, each note in two lines of the pixel font's own letters; the render scale and the film look moved
// off OPTIONS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawGraphics, drawOptions, GRAPHICS_ROWS, OPTION_ROWS, wrap } from '../src/flight/panels.js';
import { GFX, NOT_HERE } from '../src/render/graphics.js';
import { GLYPHS, WIDE_GLYPHS } from '../src/render/gfx.js';

/** A canvas context that draws nothing (the panels only fill rectangles and set colors). */
const ctx = () => ({ fillStyle: '', fillRect() {}, save() {}, restore() {}, translate() {}, setTransform() {} });

test('the GRAPHICS screen: the preset first, every setting once, the browser row, back last', () => {
  assert.equal(GRAPHICS_ROWS[0], 'preset');
  assert.equal(GRAPHICS_ROWS[GRAPHICS_ROWS.length - 1], 'back');
  assert.ok(GRAPHICS_ROWS.includes('browser'));
  for (const r of GFX) assert.equal(GRAPHICS_ROWS.filter((id) => id === r.id).length, 1, r.id);
  assert.equal(GRAPHICS_ROWS.length, GFX.length + 3);
});

test('drawn, each row has its box (with its id) on the 320×180 panel, and every note fits its two lines', () => {
  const rows = Object.fromEntries(GFX.map((r) => [r.id, { label: r.label, value: r.names[0], note: r.note }]));
  rows.preset = { label: 'PRESET', value: 'CUSTOM' }; rows.browser = { label: 'NOT IN A BROWSER', note: NOT_HERE }; rows.back = { label: 'BACK' };
  const boxes = drawGraphics(ctx(), { sel: 0, rows });
  assert.deepEqual(boxes.map((b) => b.id), GRAPHICS_ROWS);
  for (const b of boxes) { assert.ok(b[1] >= 0 && b[1] + b[3] <= 180, `${b.id} on the panel`); assert.ok(b[0] + b[2] <= 320); }
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][1] >= boxes[i - 1][1] + boxes[i - 1][3] - 0.5, 'rows do not overlap');
  for (const s of [...GFX.map((r) => r.note), NOT_HERE]) assert.ok(wrap(s, 42).length <= 2, `fits two lines: ${s}`);
});

test('every label, value and note is in letters the pixel font has', () => {
  for (const s of [...GFX.flatMap((r) => [r.label, r.note, ...r.names]), NOT_HERE]) {
    for (const ch of s.toUpperCase()) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in "${s}"`);
  }
});

test('OPTIONS by id, without the settings that moved to GRAPHICS', () => {
  const ids = OPTION_ROWS.map((r) => r.id);
  assert.ok(!ids.includes('renderScale') && !ids.includes('film') && !['grain', 'fringes', 'corners'].some((id) => ids.includes(id))); // (film split into three)
  assert.equal(ids[ids.length - 1], 'back');
  assert.equal(new Set(ids).size, ids.length);
  const boxes = drawOptions(ctx(), { sel: 0, size: 0.7, shown: 0.7, values: { screen: 'FIT', invertFly: true } });
  assert.deepEqual(boxes.map((b) => b.id), ids);
  // (the UI size row moved to the VIDEO screen with the screen fit and the FPS counter: no slider here now)
  assert.ok(!ids.includes('uiSize') && !ids.includes('screen') && !ids.includes('fps'));
  for (const b of boxes) assert.ok(b[1] >= 0 && b[1] + b[3] <= 180);
});
