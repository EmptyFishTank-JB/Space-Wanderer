// The ?rscale=N dev and screenshot override (src/render/ui.js): any render scale from 1 to 8 for one page, never kept.
import test from 'node:test';
import assert from 'node:assert/strict';

async function load(search) {
  globalThis.location = { search };
  try { return await import(`../src/render/ui.js?case=${encodeURIComponent(search)}`); } finally { delete globalThis.location; }
}

test('?rscale=4 and ?rscale=6 set the render scale for the page (1280x720 and 1920x1080 from 320x180)', async () => {
  assert.equal((await load('?skipmenu=1&rscale=4')).renderScale(), 4);
  assert.equal((await load('?rscale=6')).renderScale(), 6);
});

test('without it, or out of range, the saved setting (1 by default) is used', async () => {
  assert.equal((await load('')).renderScale(), 1);
  assert.equal((await load('?rscale=0.5')).renderScale(), 1);
  assert.equal((await load('?rscale=12')).renderScale(), 1);
});

test('the settings offer 1X, 1.5X and 2X; 3X, 4X and 6X stay in the code, disabled; the override still reaches them', async () => {
  const m = await load('?rscale=4');
  assert.deepEqual(m.RENDER_SCALES, [1, 1.5, 2]);
  assert.deepEqual(m.RENDER_SCALES_ALL, [1, 1.5, 2, 3, 4, 6]);
  assert.equal(m.SCALE_MAX_ENABLED, 2);
  assert.equal(m.renderScale(), 4);
  assert.notEqual(m.setRenderScale(3), 3, '3X refused by the settings');
});

test('a saved 3X, 4X or 6X comes back as 2X', async () => {
  for (const v of ['3', '4', '6']) {
    globalThis.localStorage = { getItem: () => v, setItem() {} };
    try { assert.equal((await load(`?saved=${v}`)).renderScale(), 2, v); } finally { delete globalThis.localStorage; }
  }
});
