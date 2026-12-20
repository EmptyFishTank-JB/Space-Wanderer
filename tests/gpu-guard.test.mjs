// The GPU guard (src/render/graphics.js): a start or a switch to the GPU renderer arms a flag in storage that drawn
// frames clear; a game killed while frozen on the card finds it at its next start and starts on SOFTWARE.
import test from 'node:test';
import assert from 'node:assert/strict';

const KEY = 'space-wanderer.graphics', GUARD = 'space-wanderer.gpuGuard';
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
let n = 0;
async function freshGraphics(store) {
  globalThis.localStorage = store;
  return import(`../src/render/graphics.js?guard=${++n}`); // (a new copy of the module: its start runs again against this storage)
}

test('a start on GPU arms the guard, and enough drawn frames clear it', async () => {
  const s = memStorage({ [KEY]: JSON.stringify({ renderer: 'gpu' }) });
  const g = await freshGraphics(s);
  assert.equal(g.gfx('renderer'), 'gpu');
  assert.equal(g.gpuRecovered, false);
  assert.ok(s.getItem(GUARD), 'armed while the first frames are drawn');
  for (let i = 0; i < g.GPU_OK_FRAMES - 1; i++) g.gpuFrameOk();
  assert.ok(s.getItem(GUARD), 'still armed one frame short');
  g.gpuFrameOk();
  assert.equal(s.getItem(GUARD), null, 'cleared after GPU_OK_FRAMES frames');
});

test('a start that finds the guard still armed (the last one froze) falls back to SOFTWARE and says so', async () => {
  const s = memStorage({ [KEY]: JSON.stringify({ renderer: 'gpu' }), [GUARD]: '1' });
  const g = await freshGraphics(s);
  assert.equal(g.gfx('renderer'), 'software');
  assert.equal(g.gpuRecovered, true);
  assert.equal(JSON.parse(s.getItem(KEY)).renderer, 'software', 'kept, so the next start is on SOFTWARE too');
  assert.equal(s.getItem(GUARD), null, 'not armed again on SOFTWARE');
});

test('switching to GPU in the options arms the guard; SOFTWARE never does', async () => {
  const s = memStorage();
  const g = await freshGraphics(s);
  assert.equal(g.gfx('renderer'), 'software');
  assert.equal(s.getItem(GUARD), null);
  g.setGfx('renderer', 'gpu');
  assert.ok(s.getItem(GUARD), 'armed by the switch');
  // killed here: the next start recovers
  const g2 = await freshGraphics(s);
  assert.equal(g2.gfx('renderer'), 'software');
  assert.equal(g2.gpuRecovered, true);
});

test('a stray guard on a SOFTWARE start is just cleared', async () => {
  const s = memStorage({ [GUARD]: '1' });
  const g = await freshGraphics(s);
  assert.equal(g.gpuRecovered, false);
  assert.equal(s.getItem(GUARD), null);
});
