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

test('the menus offer 4X (720p) and 6X (1080p); the override still takes a scale outside them', async () => {
  const m = await load('?rscale=5');
  assert.deepEqual(m.RENDER_SCALES, [1, 1.5, 2, 3, 4, 6]);
  assert.equal(m.renderScale(), 5);
});
