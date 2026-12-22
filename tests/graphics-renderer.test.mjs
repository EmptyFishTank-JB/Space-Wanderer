// The RENDERER setting (src/render/graphics.js) and its row on the GRAPHICS screen (src/flight/panels.js): SOFTWARE for
// a new player and in no preset, GPU only when it's picked, kept with the other settings; the row after the frame
// rate, above what a browser can't do; and the screen with it still on the 180-pixel panel, whichever row is picked.
import test from 'node:test';
import assert from 'node:assert/strict';

// a browser's storage, empty, before the modules load (they read it once, as they load)
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const G = await import('../src/render/graphics.js');
const { drawGraphics, GRAPHICS_ROWS, wrap } = await import('../src/flight/panels.js');
const UI = await import('../src/render/ui.js');
const { RENDERER_NOTES } = await import('../src/render/gpu/choose.js');

test('a new player draws on the processor: SOFTWARE, and nothing chosen for the GPU yet', () => {
  const row = G.GFX.find((r) => r.id === 'renderer');
  assert.deepEqual(row.values, ['software', 'gpu']);
  assert.deepEqual(row.names, ['SOFTWARE', 'GPU']);
  assert.equal(G.gfx('renderer'), 'software');
  assert.equal(G.gfxName('renderer'), 'SOFTWARE');
  assert.deepEqual(G.live.renderer, { path: 'software', reason: 'setting', softwareGpu: false, gpu: '' });
  assert.equal(G.GFX[G.GFX.length - 1].id, 'renderer', 'after the frame rate, the last row');
});

test('in no preset: applying one leaves the renderer as it was, and the renderer never makes one CUSTOM', () => {
  for (const p of Object.values(G.PRESETS)) assert.ok(!('renderer' in p));
  G.setGfx('renderer', 'gpu');
  for (const name of G.PRESET_NAMES) {
    G.applyPreset(name);
    assert.equal(G.gfx('renderer'), 'gpu', `${name} leaves it`);
    assert.equal(G.presetOf(), name);
  }
  G.setGfx('renderer', 'software');
  assert.equal(G.presetOf(), 'ULTRA', 'still the preset');
});

test('picked and kept under the settings\' key, read back on the next visit; a value it does not take refused', async () => {
  assert.equal(G.setGfx('renderer', 'gpu'), 'gpu');
  assert.equal(JSON.parse(store.get('space-wanderer.graphics')).renderer, 'gpu');
  store.delete('space-wanderer.gpuGuard'); // (the frames drawn on GPU clear the guard, src/render/graphics.js; none are drawn here, so it is cleared by hand)
  const G2 = await import('../src/render/graphics.js?visit=2');
  assert.equal(G2.gfx('renderer'), 'gpu');
  assert.equal(G.setGfx('renderer', 'auto'), 'gpu', 'no AUTO (yet)');
  assert.equal(G.setGfx('renderer', 'webgpu'), 'gpu');
  // stepped round, either way
  assert.equal(G.stepGfx('renderer', 1), 'software');
  assert.equal(G.stepGfx('renderer', -1), 'gpu');
  assert.equal(G.stepGfx('renderer', -1), 'software');
  // a stored value it doesn't take, or none: SOFTWARE
  store.set('space-wanderer.graphics', JSON.stringify({ renderer: 'vulkan', bloom: 2 }));
  const G3 = await import('../src/render/graphics.js?visit=3');
  assert.equal(G3.gfx('renderer'), 'software'); assert.equal(G3.gfx('bloom'), 2);
  store.set('space-wanderer.graphics', JSON.stringify({ bloom: 1 }));
  const G4 = await import('../src/render/graphics.js?visit=4');
  assert.equal(G4.gfx('renderer'), 'software', 'settings kept before the row existed: SOFTWARE');
});

test('the row on the GRAPHICS screen: after the frame rate, above what a browser can\'t do', () => {
  const i = GRAPHICS_ROWS.indexOf('renderer');
  assert.equal(GRAPHICS_ROWS[i - 1], 'fpsCap');
  assert.equal(GRAPHICS_ROWS[i + 1], 'browser');
  assert.equal(GRAPHICS_ROWS.filter((id) => id === 'renderer').length, 1);
  assert.equal(GRAPHICS_ROWS.length, G.GFX.length + 3);
});

/** A canvas context that keeps the rectangles filled (the panels only fill rectangles and set colors). */
const ctx = () => { const fills = []; return { fills, fillStyle: '', fillRect(x, y, w, h) { fills.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, setTransform() {} }; };
const rowsOf = (note) => {
  const rows = Object.fromEntries(G.GFX.map((r) => [r.id, { label: r.label, value: r.names[0], note: r.note }]));
  rows.preset = { label: 'PRESET', value: 'CUSTOM' }; rows.browser = { label: 'NOT IN A BROWSER', note: 'X' }; rows.back = { label: 'BACK' };
  rows.renderer = { label: 'RENDERER', value: 'GPU (OFF)', note };
  return rows;
};

test('with the row, the screen stays 180 pixels high on a 180 layer, every row reachable, each renderer note in two lines', () => {
  UI.layoutUi(320, 180, 1);
  assert.equal(UI.UH, 180);
  const notes = Object.values(RENDERER_NOTES);
  for (const note of notes) assert.ok(wrap(note, 42).length <= 2, note);
  for (let sel = 0; sel < GRAPHICS_ROWS.length; sel++) {
    for (const note of GRAPHICS_ROWS[sel] === 'renderer' ? notes : [notes[0]]) {
      const c = ctx(), boxes = drawGraphics(c, { sel, rows: rowsOf(note) });
      const lowest = Math.max(...c.fills.map((f) => f[1] + f[3])), highest = Math.min(...c.fills.map((f) => f[1]));
      assert.ok(lowest <= 180 && highest >= 0, `row ${GRAPHICS_ROWS[sel]}: drawn from ${highest} to ${lowest}`);
      const b = boxes[sel];
      assert.ok(b[3] > 0 && b[1] >= 0 && b[1] + b[3] <= 180, `row ${GRAPHICS_ROWS[sel]} in view`);
    }
  }
  // the renderer's row picked, on a 180 layer: its box, in a window on the rows that scrolls
  const sel = GRAPHICS_ROWS.indexOf('renderer'), c = ctx(), boxes = drawGraphics(c, { sel, rows: rowsOf(RENDERER_NOTES.lost) });
  assert.equal(boxes[sel].id, 'renderer');
  assert.ok(boxes.fit < GRAPHICS_ROWS.length && boxes.bar, 'a window that scrolls');
});

test('on a taller layer (a smaller UI) the rows all show at once, the renderer\'s with them', () => {
  UI.layoutUi(1920, 1080, 5, 3); // (the layer follows the render scale now: 3X gives the 270-high layer) // (a layer 270 high: the TONE MAPPING and BAKED LIGHTING rows came, the 225 of 1600x900 no longer holds every row)
  try {
    const boxes = drawGraphics(ctx(), { sel: GRAPHICS_ROWS.indexOf('renderer'), rows: rowsOf(RENDERER_NOTES.software) });
    assert.deepEqual(boxes.filter((b) => b[3] > 0).map((b) => b.id), GRAPHICS_ROWS);
    for (const b of boxes) assert.ok(b[1] >= -UI.PY && b[1] + b[3] <= UI.UH - UI.PY, `${b.id} on the layer`);
  } finally { UI.layoutUi(320, 180, 1); }
});
