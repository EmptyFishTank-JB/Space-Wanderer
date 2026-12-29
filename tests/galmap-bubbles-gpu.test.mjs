// The galaxy map's faction bubbles on the graphics card (src/render/gpu/bubbles-*.js, stage 1 of the map's GPU port), as far
// as Node can see them: the data the shader reads (spheres, neighbor lists, walls, the screen's tile bins, the factions)
// packed from the processor's scene and read back whole, the shader's own text, the frame numbers (the clouds' coordinates
// wrapped), and the map's choice between the card and the processor (panels.js drawBubbles) with a stand-in for the card.
// The card itself is tried in a browser (tools/galmap-gpu-bubbles.mjs, dev/gpu-parity.html).
// (2026-12-29: the bubble view was removed (docs/DECISIONS.md) with src/render/bubbles3d.js and src/render/gpu/bubbles-*.js; the tests of the glass
// drawing here were retired. Kept as they were: the map's card with no WebGL2, and bubblePath, the card-or-processor rule the territory haze uses.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapGl, mapGlSized, mapGlGeneration, mapGlMade } from '../src/render/gpu/mapgl.js';
import { bubblePath, setMapGpu } from '../src/flight/panels.js';
setMapGpu(true); // (the map's card is opt-in in the game, panels.js MAP_GPU: these tests are of the card path)

test('mapgl: with no WebGL2 (Node) there is no card, and nothing runs as it loads', () => {
  assert.equal(mapGlMade(), false, 'not made before it is asked for');
  assert.equal(mapGl(), null);
  assert.equal(mapGlSized(320, 180), null);
  assert.equal(mapGlGeneration(), 0);
  // (the glass bubbles' renderBubblesGpu check went with the bubble view, 2026-12-29)
});

// ── the map's choice between the card and the processor ──
test('bubblePath: GPU only where the RENDERER row (the app\'s gpuDecide) chose it; opts.gpu overrides', () => {
  assert.equal(bubblePath({ path: 'gpu' }), 'gpu');
  assert.equal(bubblePath({ path: 'software', reason: 'no-webgl2' }), 'cpu');
  assert.equal(bubblePath({ path: 'software', reason: 'setting' }), 'cpu');
  assert.equal(bubblePath(undefined), 'cpu');
  assert.equal(bubblePath({ path: 'software' }, { gpu: true }), 'gpu');
  assert.equal(bubblePath({ path: 'gpu' }, { gpu: false }), 'cpu');
});
