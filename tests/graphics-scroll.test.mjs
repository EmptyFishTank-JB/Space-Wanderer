// The GRAPHICS screen with more rows than the 180-pixel panel has room for (src/flight/panels.js drawGraphics): as tall
// as the UI layer lets it be, all the rows at once where they fit; where they don't, a window on them that scrolls,
// the picked row always in it, the rows out of view with empty boxes (the pointer can't pick them), and a bar down the
// right; room for a row more (the renderer's, to come).
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawGraphics, GRAPHICS_ROWS } from '../src/flight/panels.js';
import { GFX } from '../src/render/graphics.js';
import * as UI from '../src/render/ui.js';

/** A canvas context that keeps the rectangles filled (the panels only fill rectangles and set colors). */
const ctx = () => { const fills = []; return { fills, fillStyle: '', fillRect(x, y, w, h) { fills.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, setTransform() {} }; };
const rowsOf = () => {
  const rows = Object.fromEntries(GFX.map((r) => [r.id, { label: r.label, value: r.names[0], note: r.note }]));
  rows.preset = { label: 'PRESET', value: 'CUSTOM' }; rows.browser = { label: 'NOT IN A BROWSER' }; rows.back = { label: 'BACK' };
  return rows;
};
const shown = (boxes) => boxes.filter((b) => b[3] > 0).map((b) => b.id);

test('the palette and the dither are rows, below the line with the matters of taste', () => {
  const i = GRAPHICS_ROWS.indexOf('palette'), j = GRAPHICS_ROWS.indexOf('dither');
  assert.ok(i > GRAPHICS_ROWS.indexOf('upscale') && j === i + 1 && j < GRAPHICS_ROWS.indexOf('browser'));
});

test('on a 180-high layer the rows don\'t all fit: a window that scrolls with the picked row, nothing drawn below the panel', () => {
  UI.layoutUi(320, 180, 1);
  const N = GRAPHICS_ROWS.length;
  for (let sel = 0; sel < N; sel++) {
    const c = ctx(), boxes = drawGraphics(c, { sel, rows: rowsOf() });
    assert.ok(boxes.fit < N, 'a window on the rows');
    assert.ok(shown(boxes).includes(GRAPHICS_ROWS[sel]), `row ${sel} in view`);
    assert.equal(shown(boxes).length, boxes.fit);
    assert.ok(boxes.bar, 'the scroll bar');
    for (const f of c.fills) assert.ok(f[1] >= 0 && f[1] + f[3] <= 180, 'on the panel');
    for (const b of boxes) assert.ok(b[1] >= 0 && b[1] + b[3] <= 180);
  }
  // a row wanted at the top: as far as it goes, the picked row kept in view
  const b = drawGraphics(ctx(), { sel: 0, top: 99, rows: rowsOf() });
  assert.equal(b.top, 0, 'the picked row (the first) keeps it at the top');
  const b2 = drawGraphics(ctx(), { sel: N - 1, top: 0, rows: rowsOf() });
  assert.equal(b2.top, N - b2.fit, 'the last row picked: scrolled to the end');
});

test('on a taller layer (a smaller UI) every row shows at once, no bar', () => {
  UI.layoutUi(1920, 1080, 5, 3); // (the layer follows the render scale now, not the screen: 3X gives the 270-high layer)  // (at 70%: a UI unit of 4 pixels, the layer 270 high: the TONE MAPPING and BAKED LIGHTING rows came, 225 no longer holds every row)
  assert.ok(UI.UH > 200);
  const boxes = drawGraphics(ctx(), { sel: 3, rows: rowsOf() });
  assert.deepEqual(shown(boxes), GRAPHICS_ROWS);
  assert.equal(boxes.bar, null);
  for (const b of boxes) assert.ok(b[1] >= -UI.PY && b[1] + b[3] <= UI.UH - UI.PY, `${b.id} on the layer`);
  UI.layoutUi(320, 180, 1);
});

test('room for one row more (the renderer\'s): the list takes it, every row reachable', () => {
  GRAPHICS_ROWS.splice(GRAPHICS_ROWS.indexOf('browser'), 0, 'renderer');
  try {
    const rows = { ...rowsOf(), renderer: { label: 'RENDERER', value: 'SOFTWARE' } };
    for (let sel = 0; sel < GRAPHICS_ROWS.length; sel++) {
      const boxes = drawGraphics(ctx(), { sel, rows });
      assert.equal(boxes.length, GRAPHICS_ROWS.length);
      assert.ok(shown(boxes).includes(GRAPHICS_ROWS[sel]));
      for (const b of boxes) assert.ok(b[1] >= 0 && b[1] + b[3] <= 180);
    }
  } finally { GRAPHICS_ROWS.splice(GRAPHICS_ROWS.indexOf('renderer'), 1); }
});
