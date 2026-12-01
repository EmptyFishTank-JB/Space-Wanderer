// A black hole's lens on a point: the images a point mass makes (the bright one outside, a faint one mirrored past the
// shadow), each seeing back to the point through the lens's own mapping; and what it bends (out in its field or beyond).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpaceRenderer } from '../src/flight/render.js';

test('a point behind the hole is seen as two images that map back to it', () => {
  const R = Object.create(SpaceRenderer.prototype);
  R.lens = { cx: 100, cy: 60, L: 30, reach: 96, shadow: 12.6, z: 4e5, nearZ: 2e5 };
  const src = [112, 51], imgs = R.lensed(...src);
  assert.equal(imgs.length, 2);
  for (const [x, y] of imgs) {
    const dx = x - 100, dy = y - 60, d = Math.hypot(dx, dy), sd = d - (30 * 30) / d; // (the lens: a pixel at d shows what's at d − L²/d)
    assert.ok(Math.abs(100 + (dx / d) * sd - src[0]) < 1e-6 && Math.abs(60 + (dy / d) * sd - src[1]) < 1e-6);
  }
  assert.ok(imgs[0][2] > imgs[1][2], 'the outer image the brighter');
  assert.deepEqual(R.lensed(400, 60), [[400, 60, 1]], 'beyond its reach: as it is');
  R.lens = null;
  assert.deepEqual(R.lensed(112, 51), [[112, 51, 1]]);
});

test('the lens bends what is out in the hole\'s field or beyond it, never your own craft', () => {
  const R = Object.create(SpaceRenderer.prototype), o = { cam: { p: [0, 0, 0], f: [1, 0, 0] } };
  R.lens = { nearZ: 2e5 };
  assert.ok(R.lensBends(o, [3e5, 1e4, 0], { id: 'npc:1' }));
  assert.ok(!R.lensBends(o, [5e4, 0, 0], { id: 'npc:2' }), 'well in front of it');
  assert.ok(!R.lensBends(o, [3e5, 0, 0], { id: 'ship' }), 'your own ship');
  R.lens = null;
  assert.ok(!R.lensBends(o, [3e5, 0, 0], { id: 'npc:1' }));
});
